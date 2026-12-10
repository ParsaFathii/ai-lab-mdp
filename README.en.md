# The MDP Lab — آزمایشگاه فرایند تصمیم مارکوف

![CI](https://github.com/ParsaFathii/ai-lab-mdp/actions/workflows/ci.yml/badge.svg)
![Live Demo](https://img.shields.io/badge/Live_Demo-online-0284c7)
![License](https://img.shields.io/badge/License-MIT-green)

The fifth project of the "AI Learning Labs" series: an interactive, bilingual (Persian/English) laboratory for the AI course that visualises **planning in Markov decision processes** with three solvers — value iteration, policy iteration and Q-iteration — on four curated grid worlds (Russell's world, the risky bridge, the cliff and the maze), all in one page that runs, compares and replays everything sweep by sweep:

- **Russell's world** — the classic 4x3 world from Russell & Norvig with a +1 goal, a −1 trap and slip noise 0.2; the value map spreads cell by cell from the terminals
- **The risky bridge** — a short direct route past three pits versus a long safe detour; raise the noise and the optimal policy visibly flips from the bridge to the detour (the crossover is exactly at noise 0.17)
- **The cliff** — the 13-step path from Sutton & Barto; with zero noise it hugs the cliff edge, at noise 0.2 it flees from it
- **The maze** — a serpentine 20-step path showing how expensive policy evaluation becomes in bigger worlds (2,121 evaluation sweeps versus 21 value-iteration sweeps)

All three methods reach the same V* and π* on every world and the page proves it with a comparison table; the algorithm core ships in two languages (JavaScript for the page, Python as the reference implementation) and is bit-identical down to the trace events.

The online, installation-free version lives here: **https://parsafathii.github.io/ai-lab-mdp/**

Previous projects of the series: [the Search Lab](https://github.com/ParsaFathii/ai-lab-search), [the Game-Playing Lab](https://github.com/ParsaFathii/ai-lab-game), [the CSP Lab](https://github.com/ParsaFathii/ai-lab-csp) and [the Logic Lab](https://github.com/ParsaFathii/ai-lab-logic)

---

## 1. Project Overview

This repository is a laboratory, not a code sample. The page is built as a single self-contained HTML file: no network requests, no CDN, no tracking — the Persian font, the styles, the algorithm core and the UI all live inside that one file. You can put `index.html` on a flash drive, run it offline and get exactly the same quality.

In the page you pick a world (Russell / bridge / cliff / maze), a method (value iteration, policy iteration or Q-iteration) and three parameters (discount γ, slip noise, living reward), then press Run. The core computes everything on the spot and produces an event-by-event trace; the UI replays it in the true order of the run: cell updates light up one by one, the value heat map rises and falls, greedy-action arrows move, and the Δ chart decays until convergence.

The core exists twice: a pure JavaScript core that runs in the page and a Python reference that mirrors it line by line. The two are cross-validated on 48 combinations (16 scenarios × 3 methods) and must be bit-identical — including the order of probability sums and the trace events. That discipline is why every number in this document can be trusted: each one comes from a real run of this core and is locked by the tests in `python/tests` and `tests/js`.

## 2. Educational Objective

The goal is to move the student from "memorising the Bellman equation" to "watching it work". When the comparison table shows value iteration converging in 27 sweeps while policy iteration needs only 2 iterations (but 48 evaluation sweeps) to reach the same policy, the sentence "policy iteration makes each sweep more expensive but needs fewer of them" stops being a slogan and gains a number. And when you drag the bridge noise from 0.16 to 0.17 and watch the start cell's arrow flip from "cross the bridge" to "take the detour", the lesson "the optimal policy is a function of the model" sticks for good.

Three more lessons hide in the same page: first, γ=1 with free stays breaks contraction (section 23); second, evaluating to full precision is wasted arithmetic — the idea behind the official name "modified policy iteration"; third, the difference between model-based planning and model-free learning (the next lab of the series) is only the source of the information, not the equation — the Q-table here is exactly the table Q-learning will have to discover.

## 3. University Concepts Covered

- Markov decision processes: the ⟨S, A, T, R, γ⟩ tuple, the Markov property, terminal states and episode end
- Probabilistic transition models with slip: intended direction with probability 1−noise and noise/2 for each perpendicular; bumping into a wall means staying put
- The destination-reward convention: the reward belongs to the destination cell; entering a terminal ends the episode
- Returns and discounting: V(s) = E[Σ γᵏ rₖ] and the role of γ<1 in convergence
- The Bellman expectation equation for a fixed policy and the Bellman optimality equation
- Value iteration (synchronous, sweep by sweep) with the ε=10⁻⁸ stopping rule
- Policy iteration and its modified variant (evaluation to ε=10⁻⁴)
- Q-iteration: the action-value form of the same Bellman update and the bridge to reinforcement learning
- Greedy policy extraction from V or Q, and why the greedy policy over V* is optimal
- Comparing model-based planning with model-free learning (the bridge to the next lab)

The list maps directly onto chapter 17 of Russell & Norvig (4th edition) and chapters 3–4 of Sutton & Barto, and matches the standard topics of Iranian AI course syllabi (MDP, value/policy iteration, policy evaluation and improvement).

## 4. Learning Objectives

After working with this lab you should be able to:

1. Formally define an MDP as ⟨S, A, T, R, γ⟩ on a small grid and write down its slip model.
2. Write the Bellman optimality equation and evaluate it by hand for a specific cell.
3. Run value iteration on Russell's world to convergence and interpret the sweeps (why values spread from the terminals).
4. Explain why approximate evaluation is enough in policy iteration and what "modified" means.
5. Extract a greedy policy from V or Q and say where it might loop.
6. Predict the effect of γ, noise and the living reward on the optimal policy and confirm it by experiment.
7. Show the difference between V(s) and Q(s,a) and the relation V(s) = max_a Q(s,a).
8. Compare model-based planning with model-free learning and say what comes from the model and what comes from experience.

## 5. Prerequisites

- Basic probability: discrete distributions, expectation, the sum over mutually exclusive outcomes (the same toolkit as the previous labs of the series)
- Familiarity with dynamic programming and iterative fixed-point computation
- Reading a table and a simple bar chart
- For the implementation part: basic Python 3 and JavaScript; no libraries are required (the Python standard library and Node are enough to run the tests)

No reinforcement-learning background is needed; this lab is deliberately placed before it in the series and acts as its entry bridge.

## 6. Intuitive Explanation

Picture a robot walking on a tiled floor. Its goal is a gold tile; pit, cliff and trap tiles end the attempt badly. The floor is slippery: when you choose "up" you go up with probability 0.8, swerve right with 0.1 and left with 0.1; if you bump into something you stay where you are and pay for the step. Add three things: a reward per cell, a discount γ that says "later rewards matter less", and the question "what is the best thing I can do from this cell?" — the answer is V(s), and the list of best moves for all cells is the policy π.

There are two ways to find it: answer every question simultaneously, sweep by sweep (value iteration — "values first, policy later"), or pick a habit first, see what it is worth, and change it wherever a better move exists until no cell wants to change (policy iteration — "policy first, values along the way"). Q-iteration is the same work as value iteration but stores the value of every action-in-every-cell — the same table that model-free reinforcement learning will have to learn from experience.

## 7. Mathematical Foundations

**The MDP tuple.** ⟨S, A, T, R, γ⟩: S is the set of non-wall cells, A = {up, right, down, left}, the transition function T(s,a,s′) is the probability of reaching s′ after taking a in s, R is the reward and γ ∈ [0,1) the discount.

**The slip model.** With probability 1−noise the intended direction is taken, and each perpendicular direction gets noise/2. A move into a wall or off the grid keeps the agent in place. T(s,a,s) is therefore always fed by bumps and stays, and every row of T sums to one (the tests check this for every cell).

**The destination-reward convention.** Each step's reward belongs to the destination cell: if the destination is a terminal, its value (+1, −1, pit −1, cliff −100) is paid and the episode ends; otherwise the living reward is paid — a bump-induced stay is a full step and pays the living reward too. Terminal values are defined as zero and no action leaves a terminal.

**Returns.** The return of an episode from s under policy π is E[Σ_{k≥0} γᵏ rₖ] and V^π(s) is its expectation. With γ<1 and a non-positive living reward per step, the series always converges absolutely.

**Bellman expectation equation (fixed policy):**

V^π(s) = Σ_{s′} T(s, π(s), s′) · [R(s′) + γ · V^π(s′)]

**Bellman optimality equation:**

V*(s) = max_a Σ_{s′} T(s,a,s′) · [R(s′) + γ · V*(s′)]

and its action-value form: Q*(s,a) = Σ_{s′} T(s,a,s′)·[R(s′) + γ·V*(s′)] with V*(s) = max_a Q*(s,a). Any greedy policy over V* is optimal: π*(s) = argmax_a Σ_{s′} T(s,a,s′)·[R(s′) + γ·V*(s′)].

**Stopping rules.** Value iteration and Q-iteration stop when the largest value change of a sweep drops below ε=10⁻⁸; in policy iteration every evaluation runs to ε=10⁻⁴ (capped at 200 sweeps) and the whole algorithm stops when an improvement changes no cell.

## 8. The Algorithm

**Value iteration (vi).** Initialise V to zero; in every sweep apply the Bellman optimality update to every non-terminal cell using the previous sweep's values (synchronous update: all of Vₖ moves to Vₖ₊₁). A sweep's Δ is the largest change; Δ<ε means converged. The final policy is extracted greedily at the end.

**Policy iteration (pi).** Start from an arbitrary policy (here: everything "up"). Loop: (1) evaluate — iterate the Bellman expectation equation under the fixed policy to ε=10⁻⁴; (2) improve — take the greedy action of the fresh V in every cell and record the changed ones; if nothing changed, the policy is stable and we are done. This is exactly "modified policy iteration": the evaluation does not run to full convergence — and that is enough, because the improvement step only needs to detect strictly better orderings.

**Q-iteration (qs).** Initialise the Q-table to zero; in every sweep compute for every (s,a) pair: Q′(s,a) = Σ_{s′} T(s,a,s′)·[R(s′) + γ·max_{a′}Q(s′,a′)]; each cell's V becomes the max of its row. The stopping rule is the same Δ<ε on V. The final Q-table is exactly what Q-learning will have to discover from experience in the next lab — here the model computes it.

## 9. Step-by-Step Walkthrough

**Value iteration on Russell's world (γ=0.9, noise=0.2, living=−0.04).** Sweep 1: cells far from the terminals only see their own noise and every V lands at −0.04, except the cells adjacent to terminals which pick up the ±1 effect. From sweep 2 on, the wave of information travels back from +1 and −1, and each sweep fills roughly one "distance row". Sweep 27: Δ crosses 6.2×10⁻⁹ and the algorithm stops. Result: V(start) = 0.5003 and the optimal policy leaves the start upwards — the left column, the only route that never brushes the −1 trap. With zero noise the same answer arrives in 6 sweeps with V(start)=0.6206; at noise 0.4 it takes 73 sweeps with V(start)=0.3234 — noise eats the value gaps and slows convergence.

**Policy iteration on the same world.** Iteration 1: evaluating the "all up" policy takes 32 sweeps to reach Δ<10⁻⁴; the improvement changes several cells. Iteration 2: evaluation takes 16 sweeps; the improvement changes nothing — done. In total 48 evaluation sweeps and 2 iterations with V(start)=0.5003; the policy is identical, cell for cell, to value iteration's output. On the maze the same algorithm needs 21 iterations and 2,121 evaluation sweeps — exactly the comparison that makes the cost of evaluation tangible.

**The risky bridge and the moment of the flip.** At noise=0.1 the policy leaves the start "right": cross the bridge (V(start)=0.1562, 29 sweeps). At noise 0.17 the policy turns "down": take the detour (V(start)=0.0226, 37 sweeps). At noise=0.3 even moving barely pays because you still pass the pits: V(start)=−0.0498. The whole story is recorded in demo.gif.

**The cliff.** With zero noise: 15 sweeps and the optimal 13-step path that keeps a one-cell distance from the cliff until the very last moment (descending earlier means touching the cliff). At noise=0.2 the whole row beside the cliff turns around and suggests "up" — the −100 risk outweighs the step cost; V(start) collapses from −6.8933 to −9.2263.

## 10. Pseudocode

**Value iteration:**

```text
V ← 0 for every state
repeat:
  for every non-terminal state s:
    V′(s) ← max_a Σ_{s′} T(s,a,s′)·[R(s′) + γ·V(s′)]
  V ← V′ ; Δ ← max_s |V′(s) − V(s)|
until Δ < ε
```

**Policy iteration:**

```text
π ← any action for every state
repeat:
  evaluate: V ← V^π until Δ < 1e−4
  stable ← true
  for every non-terminal state s:
    a* ← argmax_a Σ_{s′} T(s,a,s′)·[R(s′) + γ·V(s′)]
    if a* ≠ π(s): π(s) ← a* ; stable ← false
until stable
```

**Q-iteration:**

```text
Q(s,a) ← 0 for every pair
repeat:
  for every (s,a):
    Q′(s,a) ← Σ_{s′} T(s,a,s′)·[R(s′) + γ·max_{a′} Q(s′,a′)]
  Q ← Q′ ; Δ ← max change of V
until Δ < ε
```

## 11. Time and Space Complexity

**Cost of one sweep.** Every sweep touches |S| states, 4 actions each, with a sum over at most 3 transition outcomes per action: O(|S|·|A|·3) — on the maze: 29 states × 4 actions ≈ 116 updates per sweep.

**Number of sweeps.** With γ<1 the contraction rate is roughly γ, so reaching precision ε takes about log(1/ε)/log(1/γ) sweeps; that is why the cliff at γ=0.9 closes fast at zero noise (15 sweeps) while Russell's world at high noise needs 73. The practical numbers are exactly what the comparison table shows: Russell 27, bridge 29, cliff 15, maze 21.

**Policy iteration.** Each iteration = one evaluation (a few dozen sweeps) + one O(|S|·|A|) improvement. Iteration counts are small (Russell 2, bridge 7, cliff 15, maze 21) but the evaluations are expensive: 2,121 evaluation sweeps on the maze versus 21 value-iteration sweeps. That is precisely the teaching point: which method wins in which regime.

**Space.** All methods hold two |S|-sized vectors (old and new V) and, in Q-iteration, an |S|×4 table: O(|S|) and O(|S|·|A|). The event trace is capped at 9,500 events and never grows unbounded.

## 12. Architecture and Project Structure

```text
ai-lab-mdp/
├── index.html              # build output — self-contained, offline (not committed)
├── src/
│   ├── core.js             # algorithm core: worlds, transitions, vi/pi/qs, runScenario
│   ├── ui.js               # UI: heat-map board, trace replay, comparison, event log
│   ├── meta.json           # bilingual strings (fa/en) and defaults
│   └── styles.css          # shared design system with the sky-blue accent
├── python/
│   ├── ai_lab_mdp/mdp.py   # reference implementation — a line-by-line mirror of core.js
│   └── ai_lab_mdp/__init__.py
├── python/tests/test_mdp.py    # 27 pytest tests
├── tests/js/mdp.test.mjs       # 17 node:test tests against the shipped core
├── tests/js/scenarios.json     # 16 cross-validation scenarios
├── tests/js/extract_core.mjs   # extracts the shipped core from index.html for node
├── scripts/build.py            # builds index.html (embedded font, deterministic output)
├── scripts/tools.py            # cross / record / check / serve
├── docs/media/                 # real screenshots and GIF (by the recorder or first Pages run)
└── .github/workflows/          # ci.yml and pages.yml
```

The hard rule of the series: `core.js` touches no DOM, network, clock or randomness, and `mdp.py` mirrors it line by line — from the sweep order over cells to the order of probability sums and the tie-breaking rule (first strictly-better action wins, tried in the order up/right/down/left). `runScenario` has the same contract in both and its JSON output (result, stats, trace) is compared bit for bit in cross-validation.

## 13. Screenshots

All four screenshots below were taken from a real run of this page (with Playwright and headless Chromium), not hand-drawn:

![Desktop, Persian — Russell's world, value iteration converged](docs/media/screenshot-desktop-fa.png)

![Comparing the three methods on the same parameters](docs/media/screenshot-desktop-fa-compare.png)

![English version](docs/media/screenshot-desktop-en.png)

![Mobile view at 390px](docs/media/screenshot-mobile-fa.png)

## 14. Recorded GIFs

The GIF below shows the policy flip in the bridge world: value iteration first runs at noise 0.1 and crosses the bridge; the noise then rises to 0.25, it runs again, and the start cell's arrow turns down — take the detour:

![The policy flip in the bridge world](docs/media/demo.gif)

## 15. Live Demo

**https://parsafathii.github.io/ai-lab-mdp/**

The site is published by GitHub Actions through the Pages workflow: after every push to main the page is built, the media are recorded and committed, and the site is deployed. For offline use see section 17.

## 16. Using the Online Demo

1. **Pick a world** (the "World" bar: Russell / Risky bridge / The cliff / The maze). Below the picker the world's ASCII definition and the current parameters are shown.
2. **Pick a method** (value iteration / policy iteration / Q-iteration).
3. **Parameters**: discount γ (0.50–0.99), slip noise (0–0.4) and living reward (−2 to +1). Any change resets the current run.
4. **Run** builds the trace and replays it; "Step" advances one batch of events; "Reset" rewinds. Space runs/pauses, S steps, N resets; keys 1–4 switch worlds.
5. Hover any cell to see its V, its four Q-values and the greedy action; cells with a circular glyph mean "staying put is the best move" (a bump).
6. **Run comparison** executes all three methods with the same parameters: sweeps to convergence, V(start), and whether each method's policy matches value iteration's.
7. **Event log** shows the trace line by line: every cell update and every top-level event (sweep, convergence, policy improvement…).

## 17. Local Installation and Running

`index.html` is fully self-contained and works offline; a modern browser is the only requirement. To serve it from a local static server (Python 3, no dependencies):

```bash
git clone https://github.com/ParsaFathii/ai-lab-mdp.git
cd ai-lab-mdp
python3 scripts/build.py          # builds index.html (downloads and caches the font once)
python3 scripts/tools.py serve --port 8765
# open http://127.0.0.1:8765
```

Running the tests and the repository quality gate (for contributors):

```bash
python3 -m pytest python/tests -q          # 27 tests
node --test tests/js/mdp.test.mjs          # 17 tests
python3 scripts/tools.py cross             # cross-validation 48/48
python3 scripts/tools.py check             # repository quality gate
```

## 18. Worked Examples

**Example 1 — the price of steps on Russell's world.** Run with γ=0.9, noise=0.2 and living=−0.04: V(start)=0.5003 in 27 sweeps. Now only change the living reward to −1: V(start) falls to −2.7911 in 22 sweeps — the policy is the same, but "how much playing is worth" has changed.

**Example 2 — the short horizon.** Only set γ=0.5: V(start)=−0.0007, meaning the distant gold is almost worthless to an impatient robot; the policy heads for the cheapest path, not the biggest reward. That is exactly γ's role in valuing the future.

**Example 3 — the bridge crossover.** Turn the noise from 0.16 (V=0.0374, policy: bridge) to 0.17 (V=0.0226, policy: detour) — this is the decision boundary. With a living reward of −0.05 the boundary moves to a higher noise because detouring has become more expensive.

**Example 4 — fleeing the cliff.** In the cliff world raise the noise from 0 to 0.2: sweeps go from 15 to 98, V(start) falls from −6.8933 to −9.2263, and the row beside the cliff completely turns to "up".

**Example 5 — comparing methods on the maze.** Press "Run comparison": value iteration 21 sweeps, policy iteration 21 iterations but 2,121 evaluation sweeps, Q-iteration 21 sweeps — and all three policies are identical.

## 19. Suggested Experiments

1. **Sweep γ**: on Russell's world raise γ from 0.50 to 0.99 step by step and plot V(start) and the sweep count; explain where the V(start) curve takes off.
2. **Sweep the bridge noise**: raise the noise 0.01 at a time and find the exact flip point; repeat with a living reward of −0.05. Explain the boundary as a function of the step cost.
3. **Positive living reward**: set the living reward to +1 on the cliff; the optimal policy drifts towards endless wandering — why does γ<1 keep the values finite?
4. **More precise evaluation in policy iteration**: in the Python reference raise the evaluation ε from 10⁻⁴ to 10⁻⁶ and record the maze's evaluation sweeps before and after; does the final policy change?
5. **The flip boundary vs γ**: measure the bridge's noise crossover at γ=0.8, 0.9 and 0.99 and relate it to discounting near and far risks.
6. **Compare VI and PI on your own world**: add a new world to `WORLDS` in both cores (they must change together and pass cross-validation) and take the comparison table for it.

## 20. Student Exercises

1. Write down the full slip model of cell (1,0) of Russell's world under the "up" action (probabilities and destinations).
2. Solve the Bellman optimality equation by hand for cell (0,3) — the cell next to the goal — using this lab's numbers, and find its V.
3. Show that if every cell pays the same living reward c<0 and γ=1, the return of any policy that reaches a terminal is at most +1−c·(path length).
4. Trace policy iteration by hand on the bridge at noise=0.3 with the initial policy "everything up": which cells change action in the first iteration?
5. Write a small script that lists the cells of Russell's V* where two actions are tied within 0.01; interpret those cells with multiple optimal policies.
6. Explain the difference between the synchronous update (this page's VI) and the in-place (Gauss-Seidel) update, and say which usually needs fewer sweeps and why.

## 21. Conceptual Questions

1. Why is γ=1 not offered on the slider? What exactly breaks at γ=1?
2. Why does the reward belong to the "destination" and not the "source"? What changes in V if it is reversed?
3. Why is evaluating to 10⁻⁸ unnecessary in policy iteration?
4. If a new cell is added in the middle of the bridge, does the noise crossover move up or down? Why?
5. What does the Q-table of Q-iteration have to do with Q-learning in the next lab? What is the same and what differs?
6. Why is the greedy policy over V* optimal, while the greedy policy over an inexact V may loop?

## 22. Answers and Solution Hints

**Q1.** With γ=1 and free stays (a bump with no extra cost), the Bellman backup stops contracting: the equation V(s) = R + V(s) for stays has no finite solution and the sweeps either never end or the values drift. Since the slider does not offer free stays, γ is capped at 0.99.

**Q2.** With the destination convention, the "step cost" is charged exactly once per transition and entering a terminal pays only the terminal's value; reversed (source reward), entering the goal would also pay the living reward and every V would drop by at most one step's cost. The policy usually survives but every number shifts — which is why the convention must be explicit and fixed.

**Q3.** The improvement step only compares actions; if the evaluation error is small and roughly uniform across actions, the argmax does not change. Precision 10⁻⁴ separates genuinely better actions and cuts the cost several-fold (on the maze, exact evaluation means thousands of extra sweeps).

**Q4.** Down. Every extra cell on the direct route is one more pit-adjacent step, while the detour only grows by steps; since the direct route's risk scales with the noise but the detour's cost scales with its length, an extra cell pushes the crossover to a lower noise.

**Q5.** The structure is identical: Q(s,a) = E[R(s′) + γ·V(s′)] with V = max_a Q. Only the data source differs: here T and R are a model and deterministic sweeps compute the answer; in Q-learning the same equation is updated from real samples with a learning rate, and the model is never built explicitly.

**Q6.** Because V* satisfies the Bellman optimality equation exactly, any greedy step over it is optimal and a greedy chain cannot get stuck at a value below V(s); over an inexact V, the "seemingly better" action may enter a cycle of endless living costs — which is exactly why policy extraction happens only after convergence.

## 23. Common Pitfalls and Key Points

- **γ=1 and free stays**: the defaults cap γ at 0.99; if you set γ=1 in code while stays are free, value iteration diverges or reaches a meaningless fixed point. With a negative cost per step, γ=1 becomes healthy again — try it yourself.
- **The reward convention**: entering a terminal pays "only" the terminal's value; that step's living reward is not added. Mixing this up breaks every comparison with AIMA/CS188.
- **A bump is a stay and a cost**: every bump is a full step and pays the living reward; there is no free staying — this is what keeps meaningless in-place arrows out of the optimal policy.
- **Truncated evaluation in policy iteration is not a bug**: the 200-sweep cap per evaluation is deliberate (modified policy iteration); just remember V(start) may differ from value iteration's at the 10⁻⁴ scale.
- **Synchronous updates**: every method copies the whole vector from Vₖ to Vₖ₊₁; writing it in-place brings the cell order into the answer and breaks the bit-exact cross-validation.
- **Sum order and tie-breaking**: transition outcomes are summed in ascending destination order and the best action is "first strictly better"; changing either without changing both cores breaks the 48/48.
- **The heat map is relative**: each cell's colour is relative to the min/max of the current display, so do not compare colours across different parameters — read the numbers.

## 24. References

1. Russell, S. & Norvig, P. — *Artificial Intelligence: A Modern Approach*, 4th ed., Pearson, 2021 — chapter 17 (Making Complex Decisions): MDPs, the Bellman equations, value and policy iteration; this lab's 4x3 world comes from that chapter.
2. Sutton, R. S. & Barto, A. G. — *Reinforcement Learning: An Introduction*, 2nd ed., MIT Press, 2018 — chapter 3 (MDPs and the cliff world) and chapter 4 (value iteration, modified policy iteration, iterative policy evaluation).
3. Bellman, R. — *Dynamic Programming*, Princeton University Press, 1957 — the origin of the Bellman equation and the value-iteration algorithm.
4. Berkeley CS188 — *Artificial Intelligence* (course materials, berkeley.edu) — the common grid-world slip model and destination-reward convention this lab follows.
5. Stanford CS221 — *Artificial Intelligence: Principles and Techniques* (stanford-cs221.github.io) — the search → MDP → learning sequence this series follows.
6. Watkins, C. J. C. H. — *Learning from Delayed Rewards*, PhD thesis, Cambridge, 1989 — the definition of Q-learning; for the link between this lab's Q-table and model-free learning.
7. Puterman, M. L. — *Markov Decision Processes: Discrete Stochastic Dynamic Programming*, Wiley, 1994 — the complete theoretical reference, with convergence proofs and precise conditions.

## 25. Contributing

Thanks for investing your time! Open an Issue to report a bug or suggest an improvement, and send a Pull Request for changes. Before submitting, `python3 scripts/tools.py check` and both test suites must pass. The algorithm core (`src/core.js` and the Python reference) must stay pure, deterministic and in agreement. See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## 26. License and Copyright

This project is released under the MIT License. Copyright (c) 2026 Parsa Fathi. See [LICENSE](LICENSE) for the full text. The font embedded in the page is licensed under the SIL Open Font License 1.1 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
