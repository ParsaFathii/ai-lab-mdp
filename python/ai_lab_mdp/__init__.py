"""ai_lab_mdp — the Python reference implementation of the MDP Lab.

`mdp` carries the pure algorithm core (world model, value iteration, policy
iteration, Q-iteration) and `run_scenario` is the single entry point shared
with the JavaScript core (`src/core.js`) for cross-validation."""

from . import mdp
from .mdp import run_scenario

__all__ = ["mdp", "run_scenario"]
__version__ = "1.0.0"
