/* MDP Lab — node:test suite. Loads the exact shipped core from the built
 * index.html (tests/js/extract_core.mjs) and checks the solver contract:
 * transition sanity, convergence, the known teaching behaviours of the four
 * worlds, and method agreement (vi / pi / qs). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './extract_core.mjs';

const core = await loadCore();

const WORLDS = ['russell', 'bridge', 'cliff', 'maze'];
const METHODS = ['vi', 'pi', 'qs'];

function run(view, method, extra = {}) {
  const world = core.WORLDS[view];
  return core.runScenario({
    view, method,
    gamma: extra.gamma !== undefined ? extra.gamma : world.gamma,
    noise: extra.noise !== undefined ? extra.noise : world.noise,
    living: extra.living !== undefined ? extra.living : world.living
  });
}

test('world catalogue exposes the four curated worlds and three methods', () => {
  /* the core lives in a vm context, so compare plain values, not prototypes */
  assert.deepEqual([...core.VIEWS], WORLDS);
  assert.deepEqual([...core.METHODS], METHODS);
  for (const w of WORLDS) {
    assert.equal(typeof core.WORLDS[w].gamma, 'number');
    assert.equal(typeof core.WORLDS[w].noise, 'number');
    assert.equal(typeof core.WORLDS[w].living, 'number');
  }
});

test('transition rows sum to one everywhere, for every world and action', () => {
  for (const view of WORLDS) {
    const world = core.WORLDS[view];
    const parsed = core.parseWorld(world.rows);
    const wallsSet = {};
    parsed.walls.forEach((i) => { wallsSet[i] = true; });
    for (const cell of parsed.cells) {
      if (cell.wall || cell.terminal) { continue; }
      for (let a = 0; a < 4; a++) {
        const outs = core.transitions(parsed.width, parsed.height, wallsSet, cell.i, a, world.noise);
        const sum = outs.reduce((acc, x) => acc + x[1], 0);
        assert.ok(Math.abs(sum - 1) < 1e-12, `${view} cell ${cell.i} action ${a}: sum=${sum}`);
        assert.ok(outs.every((x) => x[1] >= 0));
      }
    }
  }
});

test('blocked actions keep the agent in place', () => {
  const parsed = core.parseWorld(core.WORLDS.russell.rows); // (1,1) is a wall
  const wallsSet = {};
  parsed.walls.forEach((i) => { wallsSet[i] = true; });
  // cell 8 = (2,0) bottom-left: moving left is off-grid -> the stay share
  // (intended + blocked down-slip) keeps more than 0.9
  const outs = core.transitions(4, 3, wallsSet, 8, 3, 0.2);
  const stayP = outs.filter((x) => x[0] === 8).reduce((acc, x) => acc + x[1], 0);
  assert.ok(stayP >= 0.9, `stay share = ${stayP}`);
  // moving up from (2,1)=9 hits the wall at (1,1)=5 -> stay
  const ups = core.transitions(4, 3, wallsSet, 9, 0, 0.2);
  const stay = ups.find((x) => x[0] === 9);
  assert.ok(stay && stay[1] > 0.5, 'blocked intended action should keep the cell with p=1-noise');
});

test('value iteration converges on every world with default parameters', () => {
  for (const view of WORLDS) {
    const r = run(view, 'vi');
    assert.equal(r.result.converged, true, `${view} should converge`);
    assert.ok(r.result.sweeps > 0 && r.result.sweeps <= core.MAX_SWEEPS);
    assert.ok(r.stats.maxDelta < core.EPS);
  }
});

test('terminals hold V=0 and carry no action; walls are marked -1', () => {
  const r = run('russell', 'vi');
  const parsed = core.parseWorld(core.WORLDS.russell.rows);
  for (let i = 0; i < parsed.cells.length; i++) {
    const c = parsed.cells[i];
    if (c.terminal) {
      assert.equal(r.result.v[i], 0);
      assert.equal(r.result.policy[i], -1);
    }
    if (c.wall) {
      assert.equal(r.result.policy[i], -1);
    }
  }
});

test("Russell's world: the start cell's optimal route avoids the -1 terminal", () => {
  const r = run('russell', 'vi');
  // start (2,0)=8 goes up the safe left column (never brushes the -1 at index 6)
  assert.equal(r.result.policy[8], 0, 'start should move up');
  assert.ok(Math.abs(r.result.vStart - 0.50035) < 1e-3);
});

test("Russell's world under max noise: values drop but the goal still dominates", () => {
  const r = run('russell', 'vi', { noise: 0.4 });
  assert.equal(r.result.converged, true);
  assert.ok(r.result.vStart > 0 && r.result.vStart < 0.5,
    `vStart=${r.result.vStart} should sit in (0, 0.5)`);
});

test('bridge: the optimal route flips from the bridge to the detour as noise rises', () => {
  const low = run('bridge', 'vi', { noise: 0.05 });
  const high = run('bridge', 'vi', { noise: 0.3 });
  assert.equal(low.result.policy[low.result.startIdx], 1, 'low noise: take the bridge (right)');
  assert.equal(high.result.policy[high.result.startIdx], 2, 'high noise: descend to the detour');
});

test('cliff: zero noise hugs the cliff line, high noise backs away from it', () => {
  const n0 = run('cliff', 'vi', { noise: 0.0 });
  // width 12; the row above the cliff is row 2 -> indices 24..34
  const hugs = [24, 25, 26].every((i) => n0.result.policy[i] === 1);
  assert.ok(hugs, 'with no slip the row above the cliff moves right');
  const n2 = run('cliff', 'vi', { noise: 0.2 });
  assert.equal(n2.result.policy[24], 0, 'with slip the row above the cliff moves up');
});

test('cliff: the greedy policy walks the optimal 13-step path (deterministic case)', () => {
  const r = run('cliff', 'vi', { noise: 0.0 });
  const parsed = core.parseWorld(core.WORLDS.cliff.rows);
  const wallsSet = {};
  parsed.walls.forEach((i) => { wallsSet[i] = true; });
  let i = r.result.startIdx, steps = 0;
  const seen = new Set();
  while (!parsed.cells[i].terminal && steps < 100 && !seen.has(i)) {
    seen.add(i);
    const a = r.result.policy[i];
    const width = parsed.width, height = parsed.height;
    const row = Math.floor(i / width), col = i % width;
    const D = [[-1, 0], [0, 1], [1, 0], [0, -1]][a];
    const nr = row + D[0], nc = col + D[1];
    i = (nr < 0 || nr >= height || nc < 0 || nc >= width || wallsSet[nr * width + nc]) ? i : nr * width + nc;
    steps += 1;
  }
  assert.equal(steps, 13, `greedy path length = ${steps}`);
  assert.ok(parsed.cells[i].terminal && parsed.cells[i].value > 0, 'path ends on the +1 goal');
});

test('maze: the greedy policy reaches the goal in exactly 20 steps', () => {
  const r = run('maze', 'vi');
  const parsed = core.parseWorld(core.WORLDS.maze.rows);
  const wallsSet = {};
  parsed.walls.forEach((i) => { wallsSet[i] = true; });
  let i = r.result.startIdx, steps = 0;
  const seen = new Set();
  while (!parsed.cells[i].terminal && steps < 100 && !seen.has(i)) {
    seen.add(i);
    const a = r.result.policy[i];
    const width = parsed.width, height = parsed.height;
    const row = Math.floor(i / width), col = i % width;
    const D = [[-1, 0], [0, 1], [1, 0], [0, -1]][a];
    const nr = row + D[0], nc = col + D[1];
    i = (nr < 0 || nr >= height || nc < 0 || nc >= width || wallsSet[nr * width + nc]) ? i : nr * width + nc;
    steps += 1;
  }
  assert.equal(steps, 20, `greedy path length = ${steps}`);
});

test('policy iteration converges to the same policy and V(start) as value iteration', () => {
  for (const view of WORLDS) {
    const vi = run(view, 'vi');
    const pi = run(view, 'pi');
    assert.equal(pi.result.converged, true, `${view}: pi converges`);
    assert.deepEqual(pi.result.policy, vi.result.policy, `${view}: policies match`);
    assert.ok(Math.abs(pi.result.vStart - vi.result.vStart) < 0.01,
      `${view}: |vStart_vi - vStart_pi| = ${Math.abs(pi.result.vStart - vi.result.vStart)}`);
    assert.ok(pi.result.iterations >= 1);
    assert.equal(pi.result.evalSweeps, pi.result.sweeps);
  }
});

test('Q-iteration reproduces the value-iteration policy and stores per-action Q', () => {
  for (const view of WORLDS) {
    const vi = run(view, 'vi');
    const qs = run(view, 'qs');
    assert.deepEqual(qs.result.policy, vi.result.policy, `${view}: policies match`);
    assert.ok(Math.abs(qs.result.vStart - vi.result.vStart) < 1e-6);
    for (let i = 0; i < qs.result.q.length; i++) {
      assert.equal(qs.result.q[i].length, 4);
      const mx = Math.max(...qs.result.q[i]);
      assert.ok(Math.abs(mx - qs.result.v[i]) < 1e-9, `${view}: V equals max Q at ${i}`);
    }
  }
});

test('gamma 0.5 makes the far goal barely worth reaching on Russell world', () => {
  const r = run('russell', 'vi', { gamma: 0.5 });
  assert.ok(Math.abs(r.result.vStart) < 0.05, `vStart=${r.result.vStart}`);
});

test('the trace replays: applying every event reproduces the final values', () => {
  const r = run('russell', 'vi');
  const v = new Array(r.result.v.length).fill(0);
  for (const ev of r.trace) {
    if (ev.t === 'u') { v[ev.i] = ev.n; }
  }
  for (let i = 0; i < v.length; i++) {
    assert.ok(Math.abs(v[i] - r.result.v[i]) < 1e-12, `trace replay mismatch at ${i}`);
  }
});

test('runScenario is deterministic: identical calls give identical JSON', () => {
  const a = JSON.stringify(run('bridge', 'qs', { noise: 0.22 }));
  const b = JSON.stringify(run('bridge', 'qs', { noise: 0.22 }));
  assert.equal(a, b);
});

test('unknown views and methods are rejected', () => {
  assert.throws(() => core.runScenario({ view: 'nope', method: 'vi' }));
  assert.throws(() => core.runScenario({ view: 'russell', method: 'nope' }));
});
