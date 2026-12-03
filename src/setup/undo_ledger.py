"""How the undo journal (undo_journal.py) reads its lines and when it stops trying an undo — no Playwright, so the kit's
own tests load it.

Lines: `{"open": entry}` when a test writes an undo, `{"done": id}` once it is put back, `{"attempt": id}` for each
sweep that sent it and got no put-back status, `{"gaveUp": id}` once the sweep stops trying it. An undo done or given up
is closed: no sweep sends it again, and a file holding only closed undos is removed. The same lines as the TypeScript
pack's journal, so either pack's sweep puts back what the other wrote.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

# An undo is given up once a sweep fails it for the third time…
UNDO_MAX_ATTEMPTS = 3
# …or fails it when older than this; a PUT or PATCH older than this is given up unsent.
UNDO_MAX_AGE_HOURS = 24
MAX_AGE_MS = UNDO_MAX_AGE_HOURS * 60 * 60_000


def read_ledger(text: str, parse: Callable[[str], Any] = json.loads) -> list[dict[str, Any]]:
    """The undos of one journal file still open, oldest first, each `{"entry": …, "attempts": n}` — the sweeps that
    failed it so far."""
    still_open: dict[str, dict[str, Any]] = {}
    for line in text.split("\n"):
        if not line.strip():
            continue
        try:
            record = parse(line)
        except ValueError:
            continue  # a line a killed worker left half written: its undo never started
        if not isinstance(record, dict):
            continue
        if isinstance(record.get("open"), dict):
            still_open[record["open"]["id"]] = {"entry": record["open"], "attempts": 0}
        known = still_open.get(record["attempt"]) if record.get("attempt") else None
        if known:
            known["attempts"] += 1
        if record.get("done"):
            still_open.pop(record["done"], None)
        if record.get("gaveUp"):
            still_open.pop(record["gaveUp"], None)
    return list(still_open.values())


def stale_unsent(entry: dict[str, Any], now: float) -> bool:
    """A PUT or PATCH older than the max age is never sent: its body would put back a state long since changed again."""
    return entry.get("method") in ("PUT", "PATCH") and now - entry["at"] > MAX_AGE_MS


def give_up_after(attempts: int, at: float, now: float) -> bool:
    """After a failed send (`attempts` counts this one): given up at the third, or when the undo is older than the max age."""
    return attempts >= UNDO_MAX_ATTEMPTS or now - at > MAX_AGE_MS
