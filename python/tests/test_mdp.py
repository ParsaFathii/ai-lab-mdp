"""MDP Lab — pytest suite for the Python reference implementation.

Mirrors the node tests: world model sanity, convergence, the known teaching
behaviours of the four worlds, method agreement and determinism."""

import importlib
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ai_lab_mdp import mdp  # noqa: E402

WORLDS = ("russell", "bridge", "cliff", "maze")
METHODS = ("vi", "pi", "qs")


def run(view, method, **params):
    world = mdp.WORLDS[view]
    scenario = {"view": view, "method": method}
    for key, default in (("gamma", world["gamma"]), ("noise", world["noise"]),
                         ("living", world["living"])):
        scenario[key] = params.get(key, default)
    return mdp.run_scenario(scenario)


def test_world_catalogue():
    assert mdp.WORLDS.keys() >= set(WORLDS)
    assert mdp.METHODS == METHODS
    for w in WORLDS:
        for key in ("gamma", "noise", "living"):
            assert isinstance(mdp.WORLDS[w][key], float)


def test_transition_rows_sum_to_one():
    for view in WORLDS:
        world = mdp.WORLDS[view]
        cells, terminals, walls, start, width, height = mdp.parse_world(world["rows"])
        walls_set = set(walls)
        for cell in cells:
            if cell["wall"] or cell["terminal"]:
                continue
            for a in mdp.ACTIONS:
                outs = mdp.transitions(cells, width, height, walls_set,
                                       cell["i"], a, world["noise"])
                total = sum(p for _, p in outs)
                assert abs(total - 1.0) < 1e-12
                assert all(p >= 0.0 for _, p in outs)


def test_blocked_actions_stay_in_place():
    cells, terminals, walls, start, width, height = mdp.parse_world(mdp.WORLDS["russell"]["rows"])
    walls_set = set(walls)
    # (2,0)=8 moving left is off-grid: the intended share stays (plus the
    # perpendicular down-slip, which is also blocked) -> dest 8 keeps > 0.9
    outs = mdp.transitions(cells, width, height, walls_set, 8, 3, 0.2)
    stay_p = sum(p for dest, p in outs if dest == 8)
    assert stay_p >= 0.9
    # (2,1)=9 moving up hits the wall (1,1)=5
    ups = mdp.transitions(cells, width, height, walls_set, 9, 0, 0.2)
    stay = [p for dest, p in ups if dest == 9]
    assert stay and stay[0] > 0.5


@pytest.mark.parametrize("view", WORLDS)
def test_value_iteration_converges(view):
    r = run(view, "vi")
    assert r["result"]["converged"] is True
    assert 0 < r["result"]["sweeps"] <= mdp.MAX_SWEEPS
    assert r["stats"]["maxDelta"] < mdp.EPS


def test_terminals_hold_zero_and_carry_no_action():
    r = run("russell", "vi")
    cells, _, _, _, width, height = mdp.parse_world(mdp.WORLDS["russell"]["rows"])
    for cell in cells:
        i = cell["i"]
        if cell["terminal"]:
            assert r["result"]["v"][i] == 0.0
            assert r["result"]["policy"][i] == -1
        if cell["wall"]:
            assert r["result"]["policy"][i] == -1


def test_russell_start_moves_up_the_safe_column():
    r = run("russell", "vi")
    assert r["result"]["policy"][8] == 0  # start (2,0) goes up
    assert abs(r["result"]["vStart"] - 0.50035) < 1e-3


def test_russell_max_noise_keeps_goal_reachable():
    r = run("russell", "vi", noise=0.4)
    assert r["result"]["converged"] is True
    assert 0 < r["result"]["vStart"] < 0.5


def test_bridge_policy_flip():
    low = run("bridge", "vi", noise=0.05)
    high = run("bridge", "vi", noise=0.3)
    start = low["result"]["startIdx"]
    assert low["result"]["policy"][start] == 1  # cross the bridge
    assert high["result"]["policy"][start] == 2  # descend to the detour


def test_cliff_noise_escape():
    n0 = run("cliff", "vi", noise=0.0)
    for i in (24, 25, 26):  # the row above the cliff
        assert n0["result"]["policy"][i] == 1
    n2 = run("cliff", "vi", noise=0.2)
    assert n2["result"]["policy"][24] == 0


def _walk(policy_result, view):
    """Follow the greedy policy; return (steps, final cell)."""
    cells, _, walls, start, width, height = mdp.parse_world(mdp.WORLDS[view]["rows"])
    walls_set = set(walls)
    i = start
    steps = 0
    seen = set()
    while not cells[i]["terminal"] and steps < 100 and i not in seen:
        seen.add(i)
        a = policy_result["result"]["policy"][i]
        i = mdp.step_index(width, height, walls_set, i, a)
        steps += 1
    return steps, i, cells


def test_cliff_optimal_path_is_thirteen_steps():
    r = run("cliff", "vi", noise=0.0)
    steps, i, cells = _walk(r, "cliff")
    assert steps == 13
    assert cells[i]["terminal"] and cells[i]["value"] > 0


def test_maze_optimal_path_is_twenty_steps():
    r = run("maze", "vi")
    steps, i, cells = _walk(r, "maze")
    assert steps == 20
    assert cells[i]["terminal"] and cells[i]["value"] > 0


@pytest.mark.parametrize("view", WORLDS)
def test_policy_iteration_agrees_with_value_iteration(view):
    vi = run(view, "vi")
    pi = run(view, "pi")
    assert pi["result"]["converged"] is True
    assert pi["result"]["policy"] == vi["result"]["policy"]
    assert abs(pi["result"]["vStart"] - vi["result"]["vStart"]) < 0.01
    assert pi["result"]["iterations"] >= 1
    assert pi["result"]["evalSweeps"] == pi["result"]["sweeps"]


@pytest.mark.parametrize("view", WORLDS)
def test_q_iteration_agrees_with_value_iteration(view):
    vi = run(view, "vi")
    qs = run(view, "qs")
    assert qs["result"]["policy"] == vi["result"]["policy"]
    assert abs(qs["result"]["vStart"] - vi["result"]["vStart"]) < 1e-6
    for i, row in enumerate(qs["result"]["q"]):
        assert len(row) == 4
        assert abs(max(row) - qs["result"]["v"][i]) < 1e-9


def test_low_discount_barely_values_the_far_goal():
    r = run("russell", "vi", gamma=0.5)
    assert abs(r["result"]["vStart"]) < 0.05


def test_trace_replay_reproduces_final_values():
    r = run("russell", "vi")
    v = [0.0] * len(r["result"]["v"])
    for ev in r["trace"]:
        if ev["t"] == "u":
            v[ev["i"]] = ev["n"]
    for i, value in enumerate(v):
        assert abs(value - r["result"]["v"][i]) < 1e-12


def test_run_scenario_is_deterministic_and_json_serialisable():
    a = run("bridge", "qs", noise=0.22)
    b = run("bridge", "qs", noise=0.22)
    assert json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def test_unknown_view_and_method_rejected():
    with pytest.raises(ValueError):
        mdp.run_scenario({"view": "nope", "method": "vi"})
    with pytest.raises(ValueError):
        mdp.run_scenario({"view": "russell", "method": "nope"})


def test_package_exports():
    pkg = importlib.import_module("ai_lab_mdp")
    assert hasattr(pkg, "run_scenario")
    assert hasattr(pkg, "mdp")
