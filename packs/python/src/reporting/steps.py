"""`with step("…"):` — a named step of a test, shown in the report — and the test's own deadline.

A step opens an Allure step (when allure-pytest is installed), records itself when it fails (the run summary's
`failedSteps`, outermost first) and keeps the test inside its time: pytest has no test timeout that works on every OS
(pytest-timeout's thread method ends the whole run on Windows), so the deadline is cooperative — each step checks the
time left and shrinks the pages' default timeouts to it, and a test past its limit fails with "The test ran out of
time (limit 30 s)", the words the TypeScript pack's report uses.

The plugin opens a test's state before its fixtures run (`begin`) and reads it after (`end`): one test at a time per
process — an xdist worker is a process.
"""

from __future__ import annotations

import contextlib
import time
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any

import pytest

try:
    import allure
except ImportError:  # the lister and a bare pytest need no Allure
    allure = None


class TestTimeout(Exception):
    """The test ran past its limit."""

    __test__ = False


@dataclass
class TestState:
    """One running test: its limit, the pages it opened (their timeouts shrink to the time left), its failed steps."""

    __test__ = False
    limit_s: float
    action_ms: int
    navigation_ms: int
    started: float = field(default_factory=time.monotonic)
    contexts: list[Any] = field(default_factory=list)
    failed: list[tuple[int, int, str]] = field(default_factory=list)
    depth: int = 0

    def left_ms(self) -> float:
        return self.limit_s * 1000 - (time.monotonic() - self.started) * 1000

    def out_of_time(self) -> TestTimeout:
        return TestTimeout(f"The test ran out of time (limit {self.limit_s:g} s)")

    def failed_steps(self) -> list[str]:
        """The failed steps, outermost first."""
        return [title for _, _, title in sorted(self.failed)]


_state: TestState | None = None  # memo: the one test this process runs now


def begin(limit_s: float, action_ms: int, navigation_ms: int) -> TestState:
    global _state  # memo: the one test this process runs now
    _state = TestState(limit_s, action_ms, navigation_ms)
    return _state


def end() -> TestState | None:
    global _state  # memo: the one test this process runs now
    state, _state = _state, None
    return state


def current() -> TestState | None:
    return _state


def watch(context: Any) -> None:
    """A browser context of the running test: its timeouts follow the test's deadline."""
    if _state is not None:
        _state.contexts.append(context)
        _shrink(_state)


def _shrink(state: TestState) -> None:
    left = max(1.0, state.left_ms())
    for context in state.contexts:
        with contextlib.suppress(Exception):  # a context closed already
            context.set_default_timeout(min(state.action_ms, left))
            context.set_default_navigation_timeout(min(state.navigation_ms, left))


def check_deadline() -> None:
    """Fails the running test when it is past its limit."""
    if _state is not None and _state.left_ms() <= 0:
        raise _state.out_of_time()


@contextlib.contextmanager
def step(title: str) -> Iterator[None]:
    """A named step: `with step("Pay and verify the total"):`."""
    state = _state
    if state is not None:
        state.depth += 1
    try:
        if state is not None:
            check_deadline()
            _shrink(state)
        if allure is None:
            yield
        else:
            with allure.step(title):
                yield
    except BaseException as error:
        if state is not None and not isinstance(error, pytest.skip.Exception):
            state.failed.append((state.depth, len(state.failed), title))
        raise
    finally:
        if state is not None:
            state.depth -= 1
