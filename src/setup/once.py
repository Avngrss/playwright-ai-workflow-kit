"""A lookup on the stand done once per worker — the item the tests of a feature stand on, found by its own requests
(setup/<app>/): the first test finds it, the others reuse what it found — a miss too, with its message — instead of
scanning the stand again. The key names what is found, for which app and role. Keep what does not change during the
run (an id, a name); a test that changes the item reads it again. What it finds is checked for every test that takes
it: an item other tests change needs their lock (shared_state.py). An xdist worker is a process: per process is per
worker.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, TypeVar, cast

from src.setup.shared_state import check_shared_items

T = TypeVar("T")
_found: dict[str, tuple[bool, Any]] = {}  # memo: what each lookup found (or the error it raised), per worker


def once_per_worker(key: str, find: Callable[[], T]) -> T:
    if key not in _found:
        try:
            _found[key] = (True, find())
        except Exception as error:  # noqa: BLE001 — a miss is kept too, with its message
            _found[key] = (False, error)
    found, value = _found[key]
    if not found:
        raise value
    check_shared_items(f'The lookup "{key}"', value)
    return cast(T, value)
