/* MDP Lab — pure algorithm core.
 * Contract: no DOM, no network, no clock, no Math.random. Determinism is what
 * allows the JS/Python cross-validation to be exact. The same file is loaded
 * by the page and executed by node:test (tests/js) and scripts/tools.py cross.
 *
 * A line-by-line mirror of python/ai_lab_mdp/mdp.py: same world parsing, same
 * transition model, same canonical outcome order, same sweep order and the
 * same tie-breaking (first strictly-better action wins, tried in the order
 * up, right, down, left).
 *
 * Conventions (documented in README section 7):
 *   actions 0=up 1=right 2=down 3=left; cells indexed row-major i = r*w + c;
 *   noise: intended 1 - noise, each perpendicular noise / 2, blocked -> stay;
 *   the reward belongs to the DESTINATION cell (terminal value or the living
 *   reward, staying included); terminals hold V = 0 and offer no actions.
 *
 * Methods: vi (value iteration), pi (policy iteration with approximate
 * evaluation, EPS_EVAL = 1e-4), qs (Q-iteration — VI in action-value form).
 *
 * runScenario({view, method, gamma, noise, living}) returns
 * {result, stats, trace} with a replayable event list, exactly like the
 * Python reference.
 */
(function (global) {
  'use strict';

  var UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;
  var ACTIONS = [UP, RIGHT, DOWN, LEFT];
  /* perpendicular actions for each action (left-of, right-of in walking order) */
  var PERP = [[LEFT, RIGHT], [UP, DOWN], [RIGHT, LEFT], [DOWN, UP]];
  var DIRS_RC = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  var EPS = 1e-8;
  var EPS_EVAL = 1e-4;
  var MAX_SWEEPS = 500;
  var MAX_EVAL_SWEEPS = 200;
  var MAX_PI_ITERS = 100;
  var MAX_STEPS = 9500;

  var VIEWS = ['russell', 'bridge', 'cliff', 'maze'];
  var METHODS = ['vi', 'pi', 'qs'];

  /* ---------------- curated worlds ----------------
   * '.' living cell, '#' wall, '+' terminal +1, '-' terminal -1,
   * 'P' pit terminal -1, 'C' cliff terminal -100, 'S' start (living cell). */
  var WORLDS = {
    russell: {
      rows: ['..+.', '.#-.', 'S...'],
      gamma: 0.9, noise: 0.2, living: -0.04
    },
    bridge: {
      rows: ['S.......+', '..P.P.P..', '.#######.', '.........'],
      gamma: 0.9, noise: 0.1, living: -0.02
    },
    cliff: {
      rows: ['............', '............', '............', 'SCCCCCCCCCC+'],
      gamma: 0.9, noise: 0.0, living: -1.0
    },
    maze: {
      rows: ['S........', '########.', '.........', '.########', '+........'],
      gamma: 0.95, noise: 0.0, living: -0.02
    }
  };

  /* ---------------- world model ---------------- */
  function parseWorld(rows) {
    var height = rows.length, width = rows[0].length;
    var cells = [], terminals = [], walls = [];
    var start = -1;
    for (var r = 0; r < height; r++) {
      for (var c = 0; c < width; c++) {
        var ch = rows[r].charAt(c);
        var i = r * width + c;
        var wall = ch === '#';
        var terminal = (ch === '+' || ch === '-' || ch === 'P' || ch === 'C');
        if (ch === 'S') { start = i; }
        var value = 0.0;
        if (ch === '+') { value = 1.0; }
        else if (ch === '-') { value = -1.0; }
        else if (ch === 'C') { value = -100.0; }
        else if (ch === 'P') { value = -1.0; }
        cells.push({ i: i, r: r, c: c, wall: wall, terminal: terminal,
                     value: value, start: ch === 'S' });
        if (wall) { walls.push(i); }
        else if (terminal) { terminals.push(i); }
      }
    }
    return { cells: cells, terminals: terminals, walls: walls, start: start,
             width: width, height: height };
  }

  function stepIndex(width, height, wallsSet, i, a) {
    var r = Math.floor(i / width), c = i % width;
    var nr = r + DIRS_RC[a][0], nc = c + DIRS_RC[a][1];
    if (nr < 0 || nr >= height || nc < 0 || nc >= width) { return i; }
    var j = nr * width + nc;
    return wallsSet[j] ? i : j;
  }

  /* Outcome list [[dest, prob], ...] in canonical order (sorted by dest index)
   * so JS and Python sum the probabilities in the same order. */
  function transitions(width, height, wallsSet, i, a, noise) {
    var acc = {};
    var dests = [stepIndex(width, height, wallsSet, i, a),
                 stepIndex(width, height, wallsSet, i, PERP[a][0]),
                 stepIndex(width, height, wallsSet, i, PERP[a][1])];
    var probs = [1.0 - noise, noise / 2.0, noise / 2.0];
    for (var k = 0; k < 3; k++) {
      acc[dests[k]] = (acc[dests[k]] || 0.0) + probs[k];
    }
    var keys = Object.keys(acc).map(Number).sort(function (x, y) { return x - y; });
    var out = [];
    for (var t = 0; t < keys.length; t++) {
      out.push([keys[t], acc[keys[t]]]);
    }
    return out;
  }

  function qValue(cells, width, height, wallsSet, v, i, a, noise, living, gamma) {
    var q = 0.0;
    var outs = transitions(width, height, wallsSet, i, a, noise);
    for (var k = 0; k < outs.length; k++) {
      var dest = outs[k][0], p = outs[k][1];
      var reward = cells[dest].terminal ? cells[dest].value : living;
      q += p * (reward + gamma * v[dest]);
    }
    return q;
  }

  /* Greedy action; the first strictly-better action wins (epsilon 1e-15),
   * tried in the canonical order up, right, down, left. */
  function bestAction(cells, width, height, wallsSet, v, i, noise, living, gamma) {
    var bestQ = null, bestA = -1;
    for (var k = 0; k < ACTIONS.length; k++) {
      var a = ACTIONS[k];
      var q = qValue(cells, width, height, wallsSet, v, i, a, noise, living, gamma);
      if (bestQ === null || q > bestQ + 1e-15) { bestQ = q; bestA = a; }
    }
    return [bestA, bestQ];
  }

  function allQ(cells, width, height, wallsSet, v, noise, living, gamma) {
    var table = [];
    for (var i = 0; i < cells.length; i++) {
      if (cells[i].wall || cells[i].terminal) {
        table.push([0.0, 0.0, 0.0, 0.0]);
      } else {
        var row = [];
        for (var a = 0; a < 4; a++) {
          row.push(qValue(cells, width, height, wallsSet, v, i, a, noise, living, gamma));
        }
        table.push(row);
      }
    }
    return table;
  }

  /* ---------------- solvers ---------------- */
  function valueIteration(cells, width, height, wallsSet, order, termsCount,
                          noise, living, gamma, trace) {
    var n = cells.length;
    var v = new Array(n); for (var z = 0; z < n; z++) { v[z] = 0.0; }
    trace.push({ t: 'init', n: n, terms: termsCount });
    var deltas = [], sweeps = 0, converged = false, updates = 0;
    for (var sweep = 1; sweep <= MAX_SWEEPS; sweep++) {
      sweeps = sweep;
      trace.push({ t: 'sweep', k: sweep });
      var newV = v.slice();
      var delta = 0.0;
      for (var oi = 0; oi < order.length; oi++) {
        var i = order[oi];
        if (cells[i].terminal) { continue; }
        var ba = bestAction(cells, width, height, wallsSet, v, i, noise, living, gamma);
        var old = v[i];
        var d = Math.abs(ba[1] - old);
        newV[i] = ba[1];
        if (d > delta) { delta = d; }
        updates += 1;
        trace.push({ t: 'u', i: i, o: old, n: ba[1], d: d, a: ba[0] });
      }
      v = newV;
      deltas.push(delta);
      if (delta < EPS) {
        converged = true;
        trace.push({ t: 'conv', k: sweeps, d: delta });
        break;
      }
      if (trace.length >= MAX_STEPS) {
        trace.push({ t: 'cap', k: sweeps });
        break;
      }
    }
    return { v: v, deltas: deltas, sweeps: sweeps, converged: converged, updates: updates };
  }

  function policyEvaluation(cells, width, height, wallsSet, order, policy,
                            noise, living, gamma, trace) {
    var n = cells.length;
    var v = new Array(n); for (var z = 0; z < n; z++) { v[z] = 0.0; }
    var evalSweeps = 0, evalDeltas = [];
    for (var sweep = 1; sweep <= MAX_EVAL_SWEEPS; sweep++) {
      evalSweeps = sweep;
      var newV = v.slice();
      var delta = 0.0;
      for (var oi = 0; oi < order.length; oi++) {
        var i = order[oi];
        if (cells[i].terminal) { continue; }
        var a = policy[i];
        var q = 0.0;
        var outs = transitions(width, height, wallsSet, i, a, noise);
        for (var k = 0; k < outs.length; k++) {
          var dest = outs[k][0], p = outs[k][1];
          var reward = cells[dest].terminal ? cells[dest].value : living;
          q += p * (reward + gamma * v[dest]);
        }
        var old = v[i];
        newV[i] = q;
        var d = Math.abs(q - old);
        if (d > delta) { delta = d; }
      }
      v = newV;
      evalDeltas.push(delta);
      trace.push({ t: 'esweep', k: sweep, d: delta });
      if (delta < EPS_EVAL) { break; }
      if (trace.length >= MAX_STEPS) {
        trace.push({ t: 'cap', k: evalSweeps });
        break;
      }
    }
    trace.push({ t: 'edone', k: evalSweeps, v: v.slice() });
    return { v: v, deltas: evalDeltas, sweeps: evalSweeps };
  }

  function policyIteration(cells, width, height, wallsSet, order, termsCount,
                           noise, living, gamma, trace) {
    var n = cells.length;
    var v = new Array(n); for (var z = 0; z < n; z++) { v[z] = 0.0; }
    var policy = new Array(n); for (var z2 = 0; z2 < n; z2++) { policy[z2] = -1; }
    for (var oi = 0; oi < order.length; oi++) {
      if (!cells[order[oi]].terminal) { policy[order[oi]] = UP; }
    }
    trace.push({ t: 'init', n: n, terms: termsCount });
    var iterations = 0, totalEvalSweeps = 0, evalDeltas = [];
    var converged = false, updates = 0;
    for (var it = 1; it <= MAX_PI_ITERS; it++) {
      iterations = it;
      trace.push({ t: 'pit', it: it });
      var ev = policyEvaluation(cells, width, height, wallsSet, order, policy,
                                noise, living, gamma, trace);
      v = ev.v;
      totalEvalSweeps += ev.sweeps;
      evalDeltas.push(ev.deltas.length ? ev.deltas[ev.deltas.length - 1] : 0.0);
      updates += ev.sweeps * order.length;
      var changed = [];
      for (var oi2 = 0; oi2 < order.length; oi2++) {
        var i = order[oi2];
        if (cells[i].terminal) { continue; }
        var ba = bestAction(cells, width, height, wallsSet, v, i, noise, living, gamma);
        if (ba[0] !== policy[i]) {
          policy[i] = ba[0];
          changed.push([i, ba[0]]);
        }
      }
      trace.push({ t: 'imp', n: changed.length, c: changed });
      if (changed.length === 0) {
        converged = true;
        trace.push({ t: 'pconv', it: iterations, es: totalEvalSweeps });
        break;
      }
      if (trace.length >= MAX_STEPS) {
        trace.push({ t: 'cap', it: iterations });
        break;
      }
    }
    return { v: v, policy: policy, deltas: evalDeltas, iterations: iterations,
             evalSweeps: totalEvalSweeps, converged: converged, updates: updates };
  }

  function qIteration(cells, width, height, wallsSet, order, termsCount,
                      noise, living, gamma, trace) {
    var n = cells.length;
    var q = [], v = new Array(n);
    for (var z = 0; z < n; z++) {
      q.push([0.0, 0.0, 0.0, 0.0]);
      v[z] = 0.0;
    }
    trace.push({ t: 'init', n: n, terms: termsCount });
    var deltas = [], sweeps = 0, converged = false, updates = 0;
    for (var sweep = 1; sweep <= MAX_SWEEPS; sweep++) {
      sweeps = sweep;
      trace.push({ t: 'sweep', k: sweep });
      var newQ = [], newV = v.slice();
      for (var z2 = 0; z2 < n; z2++) { newQ.push([0.0, 0.0, 0.0, 0.0]); }
      var delta = 0.0;
      for (var oi = 0; oi < order.length; oi++) {
        var i = order[oi];
        if (cells[i].terminal) { continue; }
        var row = [0.0, 0.0, 0.0, 0.0];
        for (var a = 0; a < 4; a++) {
          row[a] = qValue(cells, width, height, wallsSet, v, i, a, noise, living, gamma);
        }
        var bestA = UP, bestQ = row[UP];
        for (var b = 1; b < 4; b++) {
          if (row[b] > bestQ + 1e-15) { bestQ = row[b]; bestA = b; }
        }
        var old = v[i];
        var d = Math.abs(bestQ - old);
        newQ[i] = row;
        newV[i] = bestQ;
        if (d > delta) { delta = d; }
        updates += 1;
        trace.push({ t: 'u', i: i, o: old, n: bestQ, d: d, a: bestA });
      }
      q = newQ;
      v = newV;
      deltas.push(delta);
      if (delta < EPS) {
        converged = true;
        trace.push({ t: 'conv', k: sweeps, d: delta });
        break;
      }
      if (trace.length >= MAX_STEPS) {
        trace.push({ t: 'cap', k: sweeps });
        break;
      }
    }
    return { q: q, v: v, deltas: deltas, sweeps: sweeps, converged: converged, updates: updates };
  }

  /* ---------------- scenario entry point ---------------- */
  function runScenario(scenario) {
    var view = scenario && scenario.view ? scenario.view : 'russell';
    var world = WORLDS[view];
    if (!world) { throw new Error('unknown view: ' + view); }
    var method = scenario && scenario.method ? scenario.method : 'vi';
    if (METHODS.indexOf(method) < 0) { throw new Error('unknown method: ' + method); }
    var gamma = typeof scenario.gamma === 'number' ? scenario.gamma : world.gamma;
    var noise = typeof scenario.noise === 'number' ? scenario.noise : world.noise;
    var living = typeof scenario.living === 'number' ? scenario.living : world.living;

    var parsed = parseWorld(world.rows);
    var cells = parsed.cells, width = parsed.width, height = parsed.height;
    var wallsSet = {};
    for (var wi = 0; wi < parsed.walls.length; wi++) { wallsSet[parsed.walls[wi]] = true; }
    var order = [];
    for (var i = 0; i < width * height; i++) {
      if (!wallsSet[i]) { order.push(i); }
    }

    var trace = [];
    var v, deltas, sweeps, converged, updates, policy, iterations, evalSweeps, q;
    if (method === 'vi') {
      var r1 = valueIteration(cells, width, height, wallsSet, order,
                              parsed.terminals.length, noise, living, gamma, trace);
      v = r1.v; deltas = r1.deltas; sweeps = r1.sweeps;
      converged = r1.converged; updates = r1.updates;
      policy = new Array(width * height);
      for (var p1 = 0; p1 < width * height; p1++) { policy[p1] = -1; }
      for (var o1 = 0; o1 < order.length; o1++) {
        var i1 = order[o1];
        if (!cells[i1].terminal) {
          policy[i1] = bestAction(cells, width, height, wallsSet, v, i1,
                                  noise, living, gamma)[0];
        }
      }
      q = allQ(cells, width, height, wallsSet, v, noise, living, gamma);
      iterations = 0; evalSweeps = 0;
    } else if (method === 'pi') {
      var r2 = policyIteration(cells, width, height, wallsSet, order,
                               parsed.terminals.length, noise, living, gamma, trace);
      v = r2.v; policy = r2.policy; deltas = r2.deltas; sweeps = r2.evalSweeps;
      converged = r2.converged; updates = r2.updates;
      iterations = r2.iterations; evalSweeps = r2.evalSweeps;
      q = allQ(cells, width, height, wallsSet, v, noise, living, gamma);
    } else {
      var r3 = qIteration(cells, width, height, wallsSet, order,
                          parsed.terminals.length, noise, living, gamma, trace);
      q = r3.q; v = r3.v; deltas = r3.deltas; sweeps = r3.sweeps;
      converged = r3.converged; updates = r3.updates;
      policy = new Array(width * height);
      for (var p2 = 0; p2 < width * height; p2++) { policy[p2] = -1; }
      for (var o2 = 0; o2 < order.length; o2++) {
        var i2 = order[o2];
        if (!cells[i2].terminal) {
          var bestA = UP;
          for (var b = 1; b < 4; b++) {
            if (q[i2][b] > q[i2][bestA] + 1e-15) { bestA = b; }
          }
          policy[i2] = bestA;
        }
      }
      iterations = 0; evalSweeps = 0;
    }

    var result = {
      method: method,
      v: v,
      q: q,
      policy: policy,
      sweeps: sweeps,
      converged: converged,
      deltas: deltas,
      vStart: v[parsed.start],
      startIdx: parsed.start,
      width: width,
      height: height,
      iterations: iterations,
      evalSweeps: evalSweeps
    };
    var stats = {
      cells: order.length,
      terminals: parsed.terminals.length,
      walls: parsed.walls.length,
      sweeps: sweeps,
      maxDelta: deltas.length ? deltas[deltas.length - 1] : 0.0,
      updates: updates,
      converged: converged,
      vStart: v[parsed.start],
      iterations: iterations,
      evalSweeps: evalSweeps
    };
    return { result: result, stats: stats, trace: trace };
  }

  var LabCore = {
    VIEWS: VIEWS,
    METHODS: METHODS,
    WORLDS: WORLDS,
    ACTIONS: ACTIONS,
    EPS: EPS,
    EPS_EVAL: EPS_EVAL,
    MAX_SWEEPS: MAX_SWEEPS,
    MAX_STEPS: MAX_STEPS,
    parseWorld: parseWorld,
    transitions: transitions,
    qValue: qValue,
    bestAction: bestAction,
    allQ: allQ,
    runScenario: runScenario
  };

  global.LabCore = LabCore;
})(typeof window !== 'undefined' ? window : globalThis);
