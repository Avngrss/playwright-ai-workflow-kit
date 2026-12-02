"""What a test stands on, missing on the stand: the failure names the item, what is wrong with it, why the test needs it
and where a person looks — so the report sorts it under "stand data", not a bug.

    expect_stand_data(orders, StandNeed(item='project "QA shop"', problem="has no completed orders since its start",
                                        needed="the report sums completed orders", check_by_hand="QA shop → Orders, Last 6 months"))
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class StandNeed:
    """`item` — the stand's item as a person finds it; `problem` — what is missing or wrong with it; `needed` — why the
    test needs it, in one clause; `check_by_hand` — where a person looks on the stand to see it."""

    item: str
    problem: str
    needed: str
    check_by_hand: str


def stand_data_missing(need: StandNeed) -> AssertionError:
    """The error a lookup raises when the stand has no item it can use."""
    return AssertionError(f"Stand data: {need.item} {need.problem}\nNeeded: {need.needed}\nCheck by hand: {need.check_by_hand}")


def expect_stand_data(holds: Any, need: StandNeed) -> None:
    """A precondition the test asserts first — on the stand, not in the app under test."""
    if not holds:
        raise stand_data_missing(need)
