"""Reporting layer of the fixture chain. The report's tree (platform › area › feature › layer) and each test's severity
are the plugin's (src/reporting/), from the spec's folder and the plan scenario its title names — so specs need no
Allure calls; extra text goes through `attach` (src/reporting/notes.py).

A test listed in specs/known-bugs.md is expected to fail on its bug: the plugin shows it grey while it fails at the
listed step, red when it passes or fails anywhere else.
"""

from __future__ import annotations

import pytest

from src.reporting import projects
from src.reporting.notes import note
from src.setup.known_bugs import known_bug_of


@pytest.fixture(autouse=True)
def known_bug(request: pytest.FixtureRequest, aqa_project: str | None) -> None:
    own = request.node.get_closest_marker("aqa_test")
    title = str(own.kwargs.get("title", request.node.name)) if own else request.node.name
    # The other browsers' projects (firefox:, webkit:, mobile:) run UI tests — their rows say UI.
    layer = projects.layer_of(aqa_project) if aqa_project else "ui"
    bug = known_bug_of(title, layer)
    if bug:
        note(request.node, "known-bug", bug.as_dict())
