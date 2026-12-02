"""A baseline period (agents/rules/data-and-fixtures.md §A baseline period): what the app must show for a closed past
period — figures a person checked once against something other than the app (another system, a count by hand) and
signed off. A test compares the app's answer for that period with them exactly; the plan names it on its `Data:` line.
A value changes only in a plan refresh, with the reason in its Change log — never to turn a test green. Kept in
`src/data/datasets/<app>/<feature>_baseline.py`; `qa:gate` checks the sign-off. Not a screenshot's visual baseline.

    ORDERS_Q1 = baseline(
        scope="shop QA store",
        period={"from": "<first day, YYYY-MM-DD>", "to": "<last day, YYYY-MM-DD>"},
        signed_off={"on": "<YYYY-MM-DD>", "by": "QA lead", "how": "the accounting export, counted by hand"},
        values={"orders": 412, "revenue": 18_240.5},
    )
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Generic, TypedDict, TypeVar

T = TypeVar("T")

# The closed period, both days included (YYYY-MM-DD) — it ends before today, so nothing new lands in it.
Period = TypedDict("Period", {"from": str, "to": str})


class SignedOff(TypedDict):
    """When the figures were checked, by whom (a role, never a name), and against what."""

    on: str
    by: str
    how: str


@dataclass(frozen=True)
class BaselinePeriod(Generic[T]):
    scope: str
    period: Period
    signed_off: SignedOff
    values: T


def baseline(*, scope: str, period: Period, signed_off: SignedOff, values: T) -> BaselinePeriod[T]:
    """A baseline period as data — its type asks for every part of the sign-off."""
    return BaselinePeriod(scope=scope, period=period, signed_off=signed_off, values=values)
