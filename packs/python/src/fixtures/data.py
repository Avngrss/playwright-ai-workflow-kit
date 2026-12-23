"""The shared data layer — `cleanup`, the same for every app. Part of the template, never edited in a test home: an
app's own data fixtures (bound clients of the signed-in role, disposable data) go to src/fixtures/<app>/data.py, which
takes `auth_headers`, `api_request_context` and `cleanup` from this chain.

    cleanup.undo(addresses.create_undo(address.id))    what the test created or changed on the stand — journaled first
    cleanup.add(lambda: tab.close())                   what lives only in this run (a tab, a route) — never journaled

The undos run after the test, newest first, also when it failed — or when the test's API context closes, whichever
ends first. A failing undo is reported (`cleanup-failed`: the run summary's leftovers), never raised: undos at the end of
a long test never turn it red. Each undo has 10 s, all of a test's undos 40 s; a journaled undo's request carries its
limit as its own timeout, and what is left when the time is up is reported, never run — the next run's sweep puts it
back (src/setup/undo_journal.py).
"""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest

from src.fixtures.api import BEFORE_UNDOS, PENDING_UNDOS
from src.reporting.notes import note
from src.reporting.steps import restore_timeouts
from src.setup.map_block import ROOT
from src.setup.runtime import LaunchOnDemand, playwright
from src.setup.undo_journal import UndoRequest, close_undo, open_undo, put_back, send_undo, undo_role

# An undo slower than this is reported as a leftover for the sweep.
UNDO_LIMIT_S = 10.0
# All of a test's undos together; what is left after it is reported, never run.
UNDOS_LIMIT_S = 40.0

Step = Callable[[float], Any]


def answer_problem(result: Any) -> str | None:
    """A status (a journal undo's answer), a response (`.status`) or an answer read with answer_of: 300 or more is a
    failure, a 404 aside — already gone."""
    status = result if isinstance(result, int) and not isinstance(result, bool) else getattr(result, "status", None)
    return f"an undo answered {status}" if isinstance(status, int) and status >= 300 and status != 404 else None


def run_undos(steps: list[Step], clock: Callable[[], float] = time.monotonic, undo_limit_s: float = UNDO_LIMIT_S, undos_limit_s: float = UNDOS_LIMIT_S) -> list[str]:
    """Runs the steps newest first, each within its limit and all within theirs; what went wrong with each, never
    raised. A sync step cannot be cut short: one over its limit is reported when it ends."""
    problems = []
    deadline = clock() + undos_limit_s
    for step in reversed(steps):
        left = deadline - clock()
        limit = min(undo_limit_s, left)
        if left < 1:
            problems.append("no time left for an undo")
            continue
        started = clock()
        try:
            problem = answer_problem(step(limit))
        except Exception as error:  # noqa: BLE001 — reported, never thrown
            problem = str(error) or type(error).__name__
        if problem is None and clock() - started > limit:
            problem = f"an undo took over {round(limit)} s"
        if problem:
            problems.append(problem)
    return problems


class Cleanup:
    """Undo steps a test registers for what it created or changed (agents/rules/data-and-fixtures.md)."""

    def __init__(self, platform: str, role: str, test: str) -> None:
        self.platform = platform
        self.role = role
        self.test = test
        self.steps: list[Step] = []
        self.launch: LaunchOnDemand | None = None

    def undo(self, request: UndoRequest, as_role: str | None = None) -> None:
        """Puts back what the test created or changed, by the request its client builds beside the change. Written to
        the run's undo journal before the test goes on, so a run cut short is put back by the next run's sweep. Sent
        as the test's role, or as `as_role`."""
        asked = as_role if as_role is not None else self.role
        entry = open_undo(request, self.platform, "none" if asked == "none" else undo_role(self.platform, asked), self.test)

        def step(limit: float) -> int:
            with playwright() as pw:
                self.launch = self.launch or LaunchOnDemand(pw)
                status = send_undo(entry, self.launch, limit * 1000)
            if put_back(status):
                close_undo(entry)
            return status

        self.steps.append(step)

    def add(self, step: Callable[[], Any]) -> None:
        """What lives only in this run (a tab, a route) — never written down, so never put back after a crash."""
        self.steps.append(lambda _limit: step())

    def run_all(self) -> list[str]:
        steps, self.steps = self.steps, []
        try:
            return run_undos(steps)
        finally:
            if self.launch is not None:
                self.launch.close()
                self.launch = None


@pytest.fixture
def cleanup(platform: str, role: str, request: pytest.FixtureRequest) -> Iterator[Cleanup]:
    spec = Path(str(request.node.path)).resolve()
    try:
        where = spec.relative_to(ROOT).as_posix()
    except ValueError:
        where = spec.as_posix()
    own = request.node.get_closest_marker("aqa_test")
    title = str(own.kwargs.get("title")) if own else request.node.name
    registered = Cleanup(platform, role, f"{where} › {title}")

    def run_all() -> None:
        restore_timeouts()
        # Another role's browser an undo closes is still open for what must come first (a known bug's screens).
        before = request.node.stash.get(BEFORE_UNDOS, None)
        if before is not None:
            before()
        for problem in registered.run_all():
            note(request.node, "cleanup-failed", problem)

    request.node.stash[PENDING_UNDOS] = run_all
    yield registered
    run_all()
    del request.node.stash[PENDING_UNDOS]
