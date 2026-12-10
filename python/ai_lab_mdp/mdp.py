#!/usr/bin/env python3
"""MDP Lab — pure algorithm core (Python reference implementation).

A line-by-line mirror of src/core.js: same world parsing, same transition
model, same sweep order, same tie-breaking. Determinism is what allows the
JS/Python cross-validation (scripts/tools.py cross) to be exact.

Conventions (documented in README section 7):
  * Actions: 0=up, 1=right, 2=down, 3=left. Cells are indexed row-major,
    i = row * width + col.
  * Transition noise: the intended direction is taken with probability
    1 - noise; each perpendicular direction gets noise / 2. A move into a
    wall or off the grid keeps the agent in place.
  * Reward belongs to the DESTINATION cell: entering a terminal ('+', '-',
    'C' cliff, 'P' pit) pays that terminal's value and ends the episode;
    every other step (staying included) pays the living reward.
  * Terminals have V = 0 fixed and offer no actions.

Methods:
  vi — value iteration      (sweep V, extract the greedy policy at the end)
  pi — policy iteration     (evaluate the current policy, then improve)
  qs — Q-iteration          (VI expressed in action-value form)

run_scenario(scenario) is the single entry point used by the page, the
node tests and the cross-validation script. It returns a JSON-serialisable
dict {result, stats, trace} where trace is a replayable event list.
"""

from __future__ import annotations

UP, RIGHT, DOWN, LEFT = 0, 1, 2, 3
ACTIONS = (UP, RIGHT, DOWN, LEFT)
# perpendicular actions for each action (left-of, right-of in walking order)
PERP = ((LEFT, RIGHT), (UP, DOWN), (RIGHT, LEFT), (DOWN, UP))
EPS = 1e-8            # convergence threshold for vi / qs
EPS_EVAL = 1e-4       # policy-evaluation threshold (modified policy iteration:
                      # approximate evaluation is textbook-standard and keeps
                      # the sweep count bounded for gamma close to 1)
MAX_SWEEPS = 500      # sweep cap for vi / qs
MAX_EVAL_SWEEPS = 200 # sweep cap for each policy evaluation
MAX_PI_ITERS = 100    # outer cap for policy iteration
MAX_STEPS = 9500      # trace window cap (the UI warns when it is hit)

# ---------------------------------------------------------------------------
# Curated worlds. '.' living cell, '#' wall, '+' terminal +1, '-' terminal -1,
# 'P' pit terminal -1, 'C' cliff terminal -100, 'S' start (a living cell).
# Defaults: gamma, noise, living — the sliders are initialised from these.
WORLDS = {
    "russell": {
        "rows": ["..+.", ".#-.", "S..."],
        "gamma": 0.9, "noise": 0.2, "living": -0.04,
    },
    "bridge": {
        "rows": ["S.......+", "..P.P.P..", ".#######.", "........."],
        "gamma": 0.9, "noise": 0.1, "living": -0.02,
    },
    "cliff": {
        "rows": ["............", "............", "............", "SCCCCCCCCCC+"],
        "gamma": 0.9, "noise": 0.0, "living": -1.0,
    },
    "maze": {
        "rows": ["S........", "########.", ".........", ".########",
                 "+........"],
        "gamma": 0.95, "noise": 0.0, "living": -0.02,
    },
}

METHODS = ("vi", "pi", "qs")


# ---------------------------------------------------------------------------
# World model
def parse_world(rows):
    """Build the cell grid from the ASCII rows.

    Returns (cells, terminals, walls, start, width, height) where
    cells is the row-major list of cell dicts:
      {"i": index, "r": row, "c": col, "wall": bool, "terminal": bool,
       "value": terminal value or 0.0, "start": bool}
    The destination reward of a cell is its terminal value for terminals and
    the living reward for everything else (walls never become destinations)."""
    height, width = len(rows), len(rows[0])
    cells, terminals, walls = [], [], []
    start = -1
    for r in range(height):
        for c in range(width):
            ch = rows[r][c]
            i = r * width + c
            wall = ch == "#"
            terminal = ch in "+-PC"
            if ch == "S":
                start = i
            value = 0.0
            if ch == "+":
                value = 1.0
            elif ch == "-":
                value = -1.0
            elif ch == "C":
                value = -100.0
            elif ch == "P":
                value = -1.0
            cell = {"i": i, "r": r, "c": c, "wall": wall, "terminal": terminal,
                    "value": value, "start": ch == "S"}
            cells.append(cell)
            if wall:
                walls.append(i)
            elif terminal:
                terminals.append(i)
    return cells, terminals, walls, start, width, height


def step_index(width, height, walls_set, i, a):
    """Destination index when taking action a from cell i; stay if blocked."""
    r, c = divmod(i, width)
    dr, dc = DIRS_RC[a]
    nr, nc = r + dr, c + dc
    if nr < 0 or nr >= height or nc < 0 or nc >= width:
        return i
    j = nr * width + nc
    return i if j in walls_set else j


DIRS_RC = ((-1, 0), (0, 1), (1, 0), (0, -1))


def transitions(cells, width, height, walls_set, i, a, noise):
    """Outcome list [(dest, prob)] for action a from cell i, canonical order.

    The intended direction carries probability 1 - noise and each
    perpendicular direction noise / 2; blocked moves stay in place.
    Outcomes are sorted by destination index so JS and Python sum the
    probabilities in the same order (bit-identical floats).
    """
    intended = step_index(width, height, walls_set, i, a)
    left = step_index(width, height, walls_set, i, PERP[a][0])
    right = step_index(width, height, walls_set, i, PERP[a][1])
    acc = {}
    for p, dest in ((1.0 - noise, intended), (noise / 2.0, left), (noise / 2.0, right)):
        acc[dest] = acc.get(dest, 0.0) + p
    return sorted(acc.items())


def q_value(cells_by_i, width, height, walls_set, v, i, a, noise, living, gamma):
    """Expected return of taking action a in cell i under value table v."""
    q = 0.0
    for dest, p in transitions(cells_by_i, width, height, walls_set, i, a, noise):
        cell = cells_by_i[dest]
        reward = cell["value"] if cell["terminal"] else living
        q += p * (reward + gamma * v[dest])
    return q


def best_action(cells_by_i, width, height, walls_set, v, i, noise, living, gamma):
    """Greedy action with the canonical tie-break (first strictly-better wins,
    actions tried in the order up, right, down, left)."""
    best_q = None
    best_a = -1
    for a in ACTIONS:
        q = q_value(cells_by_i, width, height, walls_set, v, i, a, noise, living, gamma)
        if best_q is None or q > best_q + 1e-15:
            best_q = q
            best_a = a
    return best_a, best_q


def all_q(cells_by_i, width, height, walls_set, v, noise, living, gamma):
    """Final Q table [[q_up, q_right, q_down, q_left], ...] over all cells
    (walls and terminals get [0, 0, 0, 0])."""
    table = []
    for cell in cells_by_i.values():
        if cell["wall"] or cell["terminal"]:
            table.append([0.0, 0.0, 0.0, 0.0])
        else:
            table.append([q_value(cells_by_i, width, height, walls_set, v,
                                  cell["i"], a, noise, living, gamma)
                          for a in ACTIONS])
    return table


# ---------------------------------------------------------------------------
# Solvers
def value_iteration(cells_by_i, width, height, walls_set, order, terminals_set,
                    noise, living, gamma, trace):
    """Synchronous value iteration. Emits init / sweep / u / conv / cap events."""
    n = len(cells_by_i)
    v = [0.0] * n
    trace.append({"t": "init", "n": n, "terms": len(terminals_set)})
    deltas = []
    sweeps = 0
    converged = False
    updates = 0
    for sweep in range(1, MAX_SWEEPS + 1):
        sweeps = sweep
        trace.append({"t": "sweep", "k": sweep})
        new_v = list(v)
        delta = 0.0
        for i in order:
            cell = cells_by_i[i]
            if cell["terminal"]:
                continue
            best_a, best_q = best_action(cells_by_i, width, height, walls_set,
                                         v, i, noise, living, gamma)
            old = v[i]
            d = abs(best_q - old)
            new_v[i] = best_q
            delta = max(delta, d)
            updates += 1
            trace.append({"t": "u", "i": i, "o": old, "n": best_q,
                          "d": d, "a": best_a})
        v = new_v
        deltas.append(delta)
        if delta < EPS:
            converged = True
            trace.append({"t": "conv", "k": sweeps, "d": delta})
            break
        if len(trace) >= MAX_STEPS:
            trace.append({"t": "cap", "k": sweeps})
            break
    return v, deltas, sweeps, converged, updates


def policy_evaluation(cells_by_i, width, height, walls_set, order, policy,
                      noise, living, gamma, trace):
    """Iterative policy evaluation for the fixed policy (to EPS_EVAL).

    Emits one compact esweep marker per sweep and one edone event carrying
    the final value vector — the UI updates the heatmap in bulk."""
    n = len(cells_by_i)
    v = [0.0] * n
    eval_sweeps = 0
    eval_deltas = []
    for sweep in range(1, MAX_EVAL_SWEEPS + 1):
        eval_sweeps = sweep
        new_v = list(v)
        delta = 0.0
        for i in order:
            if cells_by_i[i]["terminal"]:
                continue
            a = policy[i]
            q = 0.0
            for dest, p in transitions(cells_by_i, width, height, walls_set,
                                       i, a, noise):
                cell = cells_by_i[dest]
                reward = cell["value"] if cell["terminal"] else living
                q += p * (reward + gamma * v[dest])
            old = v[i]
            new_v[i] = q
            delta = max(delta, abs(q - old))
        v = new_v
        eval_deltas.append(delta)
        trace.append({"t": "esweep", "k": sweep, "d": delta})
        if delta < EPS_EVAL:
            break
        if len(trace) >= MAX_STEPS:
            trace.append({"t": "cap", "k": eval_sweeps})
            break
    trace.append({"t": "edone", "k": eval_sweeps, "v": list(v)})
    return v, eval_deltas, eval_sweeps


def policy_iteration(cells_by_i, width, height, walls_set, order, terminals_set,
                     noise, living, gamma, trace):
    """Policy iteration: evaluate, improve, repeat until the policy is stable."""
    n = len(cells_by_i)
    v = [0.0] * n
    policy = [-1] * n
    for i in order:
        if not cells_by_i[i]["terminal"]:
            policy[i] = UP
    trace.append({"t": "init", "n": n, "terms": len(terminals_set)})
    iterations = 0
    total_eval_sweeps = 0
    eval_deltas = []
    converged = False
    updates = 0
    for it in range(1, MAX_PI_ITERS + 1):
        iterations = it
        trace.append({"t": "pit", "it": it})
        v, ed, es = policy_evaluation(cells_by_i, width, height, walls_set,
                                      order, policy, noise, living, gamma, trace)
        total_eval_sweeps += es
        eval_deltas.append(ed[-1] if ed else 0.0)
        updates += es * len(order)
        changed = []
        for i in order:
            if cells_by_i[i]["terminal"]:
                continue
            best_a, _ = best_action(cells_by_i, width, height, walls_set,
                                    v, i, noise, living, gamma)
            if best_a != policy[i]:
                policy[i] = best_a
                changed.append([i, best_a])
        trace.append({"t": "imp", "n": len(changed), "c": changed})
        if not changed:
            converged = True
            trace.append({"t": "pconv", "it": iterations,
                          "es": total_eval_sweeps})
            break
        if len(trace) >= MAX_STEPS:
            trace.append({"t": "cap", "it": iterations})
            break
    return v, policy, eval_deltas, iterations, total_eval_sweeps, converged, updates


def q_iteration(cells_by_i, width, height, walls_set, order, terminals_set,
                noise, living, gamma, trace):
    """Q-iteration: VI expressed in action values.

    Q_{k+1}(s,a) = sum over outcomes of p * (reward + gamma * V_k(dest))
    with V_k = max_a Q_k; V_{k+1} = max_a Q_{k+1}. The trace records one
    event per cell (the change of the cell's V = max Q)."""
    n = len(cells_by_i)
    q = [[0.0, 0.0, 0.0, 0.0] for _ in range(n)]
    v = [0.0] * n
    trace.append({"t": "init", "n": n, "terms": len(terminals_set)})
    deltas = []
    sweeps = 0
    converged = False
    updates = 0
    for sweep in range(1, MAX_SWEEPS + 1):
        sweeps = sweep
        trace.append({"t": "sweep", "k": sweep})
        new_q = [[0.0, 0.0, 0.0, 0.0] for _ in range(n)]
        new_v = list(v)
        delta = 0.0
        for i in order:
            cell = cells_by_i[i]
            if cell["terminal"]:
                continue
            row = [0.0, 0.0, 0.0, 0.0]
            for a in ACTIONS:
                row[a] = q_value(cells_by_i, width, height, walls_set,
                                 v, i, a, noise, living, gamma)
            best_a = UP
            best_q = row[UP]
            for a in (RIGHT, DOWN, LEFT):
                if row[a] > best_q + 1e-15:
                    best_q = row[a]
                    best_a = a
            old = v[i]
            d = abs(best_q - old)
            new_q[i] = row
            new_v[i] = best_q
            delta = max(delta, d)
            updates += 1
            trace.append({"t": "u", "i": i, "o": old, "n": best_q,
                          "d": d, "a": best_a})
        q = new_q
        v = new_v
        deltas.append(delta)
        if delta < EPS:
            converged = True
            trace.append({"t": "conv", "k": sweeps, "d": delta})
            break
        if len(trace) >= MAX_STEPS:
            trace.append({"t": "cap", "k": sweeps})
            break
    return q, v, deltas, sweeps, converged, updates


# ---------------------------------------------------------------------------
# Scenario entry point
def run_scenario(scenario):
    """Run one solver on one world. Returns {result, stats, trace}."""
    view = scenario.get("view", "russell")
    world = WORLDS.get(view)
    if world is None:
        raise ValueError("unknown view: " + str(view))
    method = scenario.get("method", "vi")
    if method not in METHODS:
        raise ValueError("unknown method: " + str(method))
    gamma = float(scenario.get("gamma", world["gamma"]))
    noise = float(scenario.get("noise", world["noise"]))
    living = float(scenario.get("living", world["living"]))

    rows = world["rows"]
    cells, terminals, walls, start, width, height = parse_world(rows)
    cells_by_i = {cell["i"]: cell for cell in cells}
    walls_set = set(walls)
    terminals_set = set(terminals)
    order = [i for i in range(width * height) if i not in walls_set]

    trace: list = []
    if method == "vi":
        v, deltas, sweeps, converged, updates = value_iteration(
            cells_by_i, width, height, walls_set, order, terminals_set,
            noise, living, gamma, trace)
        policy = [-1] * (width * height)   # -1 = no action (terminal or wall)
        for i in order:
            if not cells_by_i[i]["terminal"]:
                a, _ = best_action(cells_by_i, width, height, walls_set,
                                   v, i, noise, living, gamma)
                policy[i] = a
        q = all_q(cells_by_i, width, height, walls_set, v, noise, living, gamma)
        iterations = 0
        total_eval_sweeps = 0
    elif method == "pi":
        v, policy, eval_deltas, iterations, total_eval_sweeps, converged, updates = \
            policy_iteration(cells_by_i, width, height, walls_set, order,
                             terminals_set, noise, living, gamma, trace)
        deltas = eval_deltas
        sweeps = total_eval_sweeps
        q = all_q(cells_by_i, width, height, walls_set, v, noise, living, gamma)
    else:
        q, v, deltas, sweeps, converged, updates = q_iteration(
            cells_by_i, width, height, walls_set, order, terminals_set,
            noise, living, gamma, trace)
        policy = [-1] * (width * height)   # -1 = no action (terminal or wall)
        for i in order:
            if not cells_by_i[i]["terminal"]:
                best_a = UP
                for a in (RIGHT, DOWN, LEFT):
                    if q[i][a] > q[i][best_a] + 1e-15:
                        best_a = a
                policy[i] = best_a
        iterations = 0
        total_eval_sweeps = 0

    result = {
        "method": method,
        "v": v,
        "q": q,
        "policy": policy,
        "sweeps": sweeps,
        "converged": converged,
        "deltas": deltas,
        "vStart": v[start],
        "startIdx": start,
        "width": width,
        "height": height,
        "iterations": iterations,
        "evalSweeps": total_eval_sweeps,
    }
    stats = {
        "cells": len(order),
        "terminals": len(terminals),
        "walls": len(walls),
        "sweeps": sweeps,
        "maxDelta": deltas[-1] if deltas else 0.0,
        "updates": updates,
        "converged": converged,
        "vStart": v[start],
        "iterations": iterations,
        "evalSweeps": total_eval_sweeps,
    }
    return {"result": result, "stats": stats, "trace": trace}
