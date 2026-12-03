"""A value holds what a case expects of it — Playwright's `toMatchObject`, which Python's `expect` lacks (it takes only
pages, locators and API responses): every field named is there with that value, a field it adds passes, a list
expected is a list of the same length matched item by item; `contains([...])` and `any_of(type)` stand for part of a
list and for any value of a type.

    mismatches({"id": 7, "items": [{"sku": "A"}]}, {"items": contains([{"sku": "A"}])})   → []
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class contains:  # noqa: N801 — reads as the matcher it is: contains([...])
    """A list holding these items (each matched as `mismatches` does), in any order, among others."""

    items: list[Any]


@dataclass(frozen=True)
class any_of:  # noqa: N801
    """Any value of this type (`any_of(str)`, `any_of(int)`): a field the case needs present, whatever the stand says."""

    kind: type


def _shown(value: Any) -> str:
    if isinstance(value, contains):
        return f"contains({_shown(value.items)})"
    if isinstance(value, any_of):
        return f"any_of({value.kind.__name__})"
    try:
        text = json.dumps(value, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        text = repr(value)
    return text if len(text) <= 120 else f"{text[:117]}…"


def mismatches(actual: Any, expected: Any, path: str = "") -> list[str]:
    """What breaks the match — one line per field, `<path>: expected …, received …` — empty when it holds."""
    where = path or "the value"
    if isinstance(expected, any_of):
        return [] if isinstance(actual, expected.kind) else [f"{where}: expected any {expected.kind.__name__}, received {_shown(actual)}"]
    if isinstance(expected, contains):
        if not isinstance(actual, list):
            return [f"{where}: expected a list, received {_shown(actual)}"]
        missing = [item for item in expected.items if not any(not mismatches(each, item) for each in actual)]
        return [f"{where}: no item matches {_shown(item)}" for item in missing]
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            return [f"{where}: expected an object, received {_shown(actual)}"]
        found: list[str] = []
        for key, value in expected.items():
            field = f"{path}.{key}" if path else str(key)
            if key not in actual:
                found.append(f"{field}: missing (expected {_shown(value)})")
            else:
                found += mismatches(actual[key], value, field)
        return found
    if isinstance(expected, (list, tuple)):
        if not isinstance(actual, (list, tuple)):
            return [f"{where}: expected a list, received {_shown(actual)}"]
        if len(actual) != len(expected):
            return [f"{where}: expected {len(expected)} items, received {len(actual)}"]
        return [line for index, (each, wanted) in enumerate(zip(actual, expected)) for line in mismatches(each, wanted, f"{path}[{index}]")]
    if actual != expected or isinstance(actual, bool) != isinstance(expected, bool):
        return [f"{where}: expected {_shown(expected)}, received {_shown(actual)}"]
    return []


def matches_object(actual: Any, expected: Any) -> bool:
    return not mismatches(actual, expected)
