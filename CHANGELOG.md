# Changelog

All notable changes to this project are documented here. The format follows
Keep a Changelog (https://keepachangelog.com/en/1.1.0/) and the project uses
Semantic Versioning (https://semver.org/).

## [1.0.0] - 2026-12-05

### Added
- A Markov decision process core over four curated grid worlds: Russell's
  4x3 world (AIMA ch. 17), the risky bridge (short pit-flanked route vs long
  safe detour), Sutton & Barto's cliff walk and a serpentine 20-step maze —
  each with its own γ / noise / living-reward defaults.
- A slip transition model (intended 1−noise, noise/2 per perpendicular,
  blocked → stay in place) with the destination-reward convention: entering a
  terminal pays its value and ends the episode, every other step — bumps
  included — pays the living reward; terminals hold V = 0.
- Three planning methods sharing one contract: value iteration (synchronous
  sweeps to Δ < 1e−8), policy iteration (modified — evaluation to 1e−4 with a
  200-sweep cap, improvement until no cell changes) and Q-iteration (the same
  Bellman update in action-value form), each emitting a replayable event
  trace (init / sweep / cell updates / convergence / eval sweeps / policy
  improvement / caps).
- A bilingual (fa/rtl, en/ltr) single-page UI: heat-mapped value board with
  greedy-action arrows and bump glyphs, hover tooltips with the four Q-values
  per cell, a Δ-decay strip chart, parameter sliders (γ 0.50–0.99, noise
  0–0.4, living −2…+1), a per-run event log, a pseudocode panel, a theory
  panel and a comparison table that runs all three methods on the same
  parameters and checks their policies against value iteration.
- 16 curated cross-validation scenarios; the JS core and the Python reference
  are bit-identical on all 48 scenario × method combinations, including the
  trace events (verified by scripts/tools.py cross and locked in CI).
- 27 pytest tests and 17 node:test tests: transition rows sum to one, blocked
  actions stay, convergence on every world, the bridge policy flip at noise
  0.17, the cliff's 13-step optimal path and its noise-driven escape, the
  maze's 20-step path, vi/pi/qs agreement, trace replay and determinism.
- A repository quality gate (scripts/tools.py check): CSP and no-external-URL
  rules, i18n key parity, the 26-section README contract, placeholder and
  secret scans, license and media checks.
- A recording pipeline (scripts/tools.py record): four real screenshots and a
  demo GIF of the bridge policy flip, captured with headless Chromium and
  optimised with ffmpeg; re-run automatically by the Pages workflow.

### Notes
- γ is capped at 0.99: with γ = 1 and free bump-stays the Bellman backup
  stops contracting (documented in README section 23).
- The maze deliberately exposes the cost of policy evaluation: 2,121
  evaluation sweeps versus 21 value-iteration sweeps for the same policy.
