"""Stand items tests change, and the guard against reading one unprotected. A test changing a real item of the stand (a
project's settings, a profile) holds its lock (specs/project-map.md §Shared state, the Stand item column names the
item); a test reading the same item while it changes sees it half-changed. Lookups find items by their data, so which
one comes back is known only at run time: every lookup's result passes this check, and a test that reads such an item
without its lock fails at once with what to do, instead of failing now and then (agents/rules/specs.md).

The running test's locks are its own `lock=` and its describes' — the plugin hands them over (src/reporting/steps.py).
"""

from __future__ import annotations

import re
from typing import Any

from src.reporting.steps import current
from src.setup.map_block import read_map


def changed_items() -> dict[str, str]:
    """Each stand item tests change, by name → the lock their tests hold."""
    section = re.search(r"^## Shared state \(test locks\)\s*$([\s\S]*?)(?=^## |\Z)", read_map() or "", re.M)
    items: dict[str, str] = {}
    for row in (line for line in (section.group(1) if section else "").split("\n") if line.startswith("|")):
        cells = row.split("|") + ["", "", "", "", ""]
        lock = re.search(r"`([^`]+)`", cells[1])
        if not lock:
            continue
        for name in re.findall(r"`([^`]+)`", cells[3]):
            items[name.strip()] = lock.group(1)
    return items


def _name_of(value: Any) -> list[str]:
    name = value.get("name") if isinstance(value, dict) else getattr(value, "name", None)
    return [name.strip()] if isinstance(name, str) else []


def names_in(found: Any) -> list[str]:
    """The `name` of what a lookup found, and of each item it holds (a record or a list of items)."""
    if found is None or isinstance(found, (str, int, float, bool)):
        return []
    values = found if isinstance(found, (list, tuple)) else list(found.values()) if isinstance(found, dict) else list(vars(found).values()) if hasattr(found, "__dict__") else []
    return [*_name_of(found), *(name for value in values for name in _name_of(value))]


def check_shared_items(lookup: str, found: Any) -> None:
    """Fails when `found` is a stand item tests change and the running test does not hold its lock."""
    changed = changed_items()
    if not changed:
        return
    state = current()
    if state is None:
        return  # not inside a test (a session fixture): nothing to check against
    for name in names_in(found):
        lock = changed.get(name)
        if not lock or lock in state.locks:
            continue
        raise RuntimeError(
            f'{lookup} found "{name}", which tests change (lock "{lock}", specs/project-map.md §Shared state). '
            f'A test reading it while they run sees it half-changed: declare lock="{lock}" on this test or its describe, '
            "or leave the item out of the lookup, or add another item to the stand (agents/rules/specs.md)."
        )
