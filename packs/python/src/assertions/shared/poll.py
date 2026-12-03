"""A value read again until it holds — Playwright's `expect.poll`, which Python lacks:

    poll(lambda: signed_in(page, platform), "The user stays in the app, not on a sign-in page", timeout_s=25).to_be(True)
    poll(lambda: orders.count(), "Orders listed").to_equal(3)

Read at once, then after 0.1, 0.25, 0.5 and every 1 s, until it holds or the time (10 s, the checks' own) is up; the
failure names the check, what it expected, what it read last and how long it waited.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

from src.reporting.steps import check_deadline, current

INTERVALS_S = (0.1, 0.25, 0.5, 1.0)
TIMEOUT_S = 10.0


class Poll:
    def __init__(self, read: Callable[[], Any], name: str, timeout_s: float = TIMEOUT_S) -> None:
        self.read = read
        self.name = name
        self.timeout_s = timeout_s

    def _until(self, holds: Callable[[Any], bool], expected: str) -> None:
        started = time.monotonic()
        state = current()
        limit = self.timeout_s if state is None else max(0.0, min(self.timeout_s, state.left_ms() / 1000))
        attempt = 0
        while True:
            value = self.read()
            if holds(value):
                return
            waited = time.monotonic() - started
            if waited >= limit:
                raise AssertionError(f"{self.name}\nExpected: {expected}\nReceived: {value!r}\nWaited: {round(waited, 1):g} s")
            check_deadline()
            time.sleep(min(INTERVALS_S[min(attempt, len(INTERVALS_S) - 1)], max(0.0, limit - waited)))
            attempt += 1

    def to_be(self, expected: Any) -> None:
        self._until(lambda value: value is expected or (value == expected and type(value) is type(expected)), repr(expected))

    def to_equal(self, expected: Any) -> None:
        self._until(lambda value: value == expected, repr(expected))

    def to_be_truthy(self) -> None:
        self._until(bool, "a truthy value")

    def to_contain(self, part: Any) -> None:
        self._until(lambda value: value is not None and part in value, f"something containing {part!r}")


def poll(read: Callable[[], Any], name: str, timeout_s: float = TIMEOUT_S) -> Poll:
    return Poll(read, name, timeout_s)
