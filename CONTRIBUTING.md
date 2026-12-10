# Contributing

Thanks for considering a contribution!

## Ground rules

1. The algorithm core stays pure: `src/core.js` and
   `python/ai_lab_mdp/mdp.py` must not touch the DOM, the network,
   the clock or any source of randomness. Determinism is what allows the
   JS/Python cross-validation to be exact — including the event traces.
2. Every UI string goes into `src/meta.json` in **both** languages
   (`fa` and `en`). The repo check fails on missing keys.
3. Every new behaviour needs a test. A bug fix comes with the test that
   would have caught it.
4. The curated instances (the Russell 4x3 world, the risky bridge,
   the cliff walk and the serpentine maze) live identically in
   `src/core.js` and `python/ai_lab_mdp/mdp.py`, and their measured
   behaviour is frozen in the tests. Change them in one place only through a PR that updates
   both mirrors and the frozen numbers together.
5. Media in `docs/media/` is only ever produced by
   `python -I scripts/tools.py record` from the real page — no mockups.
6. Keep the single-file promise: `index.html` must remain self-contained
   (no CDN, no external requests, CSP unchanged).

## Workflow

1. Open an Issue describing the problem or proposal.
2. Branch from `main` (`git checkout -b my-topic`).
3. Before opening a PR, all of these must pass:

   ```bash
   python -I scripts/build.py
   python -m pytest python/tests -q
   node --test tests/js/mdp.test.mjs
   python -I scripts/tools.py cross
   python -I scripts/tools.py check
   ```

4. Open a Pull Request with a clear description of what changed and why.

## Reporting bugs

Include: browser and OS, the exact settings (world, method, speed,
slider values), what you expected, what happened. Screenshots help. If the bug is
a wrong result, also run the same scenario with
`python -I scripts/tools.py cross` and include the output.
