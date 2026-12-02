"""`npm run data:sweep`: put back what earlier runs left — the undo journal's undos, then AQA-marked leftovers.

The Python pack keeps no undo journal and no sweeps yet (they come with its fixtures, the kit's next part), so there
is nothing to put back: this says so and ends green.
"""

from __future__ import annotations

if __name__ == "__main__":
    print("data:sweep — nothing to put back: the Python pack's undo journal and sweeps come with its fixtures (the kit's next part)")
