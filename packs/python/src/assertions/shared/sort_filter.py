"""Sorting and filtering checks that prove the behaviour, not today's data (agents/rules/code.md): the order of what is
shown, or that every shown item matches — never a fixed count or a fixed first row on data the test does not control.
A passing check prints what it inspected, so a green run shows it looked at real data.

    assert len(prices) > 1, "Prices: at least two to compare"
    assert out_of_order(prices, "asc") == "none", "Prices: first pair out of ascending order"
    assert items_not_matching(rows, only_paid_orders) == [], "Rows that are not paid orders"
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Generic, TypeVar

from src.logging.safe_logger import safe_logger

T = TypeVar("T")


def log_sort_filter_verification(kind: str, label: str, item_count: int, checked_values: list[str]) -> None:
    sample = ", ".join(checked_values[:5])
    safe_logger.info(f"[{kind}] {label}: {item_count} item(s) checked — {sample}{', …' if len(checked_values) > 5 else ''}")


def out_of_order(values: list[Any], direction: str, strict: bool = False, label: str | None = None) -> str:
    """The first pair of shown values out of order — "none" when they are in order. Values come normalized by the
    caller (numbers for prices, timestamps for dates, lower-cased names); equal neighbours pass unless `strict`."""
    at = -1
    for index in range(1, len(values)):
        previous, value = values[index - 1], values[index]
        broken = strict if value == previous else (value < previous if direction == "asc" else value > previous)
        if broken:
            at = index
            break
    log_sort_filter_verification("sort", label or f"{direction} order", len(values), [str(value) for value in values])
    return f"{values[at - 1]} → {values[at]} at position {at + 1}" if at > 0 else "none"


@dataclass(frozen=True)
class ItemCheck(Generic[T]):
    """What every item must satisfy: the check's name, how a failure names an item, and the rule itself — kept with the
    app's assertions, so the spec holds no function."""

    label: str
    name: Callable[[T], str]
    matches: Callable[[T], bool]


def items_not_matching(items: list[T], check: ItemCheck[T]) -> list[str]:
    """The names of the shown items that break the filter — empty when every item matches."""
    log_sort_filter_verification("filter", check.label, len(items), [check.name(item) for item in items])
    return [check.name(item) for item in items if not check.matches(item)]
