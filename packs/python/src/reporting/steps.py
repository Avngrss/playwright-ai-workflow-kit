"""`with step("…"):` — a named step of a test, shown in the report.

The step opens an Allure step when allure-pytest is installed. Recording failed steps, the trace group and the
test's deadline join it with the runner (the kit's next part).
"""

from __future__ import annotations

import contextlib
from collections.abc import Iterator

try:
    import allure
except ImportError:  # the lister and a bare pytest need no Allure
    allure = None


@contextlib.contextmanager
def step(title: str) -> Iterator[None]:
    """A named step: `with step("Pay and verify the total"):`."""
    if allure is None:
        yield
        return
    with allure.step(title):
        yield
