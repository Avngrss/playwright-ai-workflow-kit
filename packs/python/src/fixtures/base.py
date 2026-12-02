"""The base of the fixture chain: pytest-playwright's browser fixtures, set by the test's project (src/reporting/
projects.py) the way the TypeScript pack's playwright.config.ts sets each project — its browser (`firefox:shop` runs
Firefox), the phone of `mobile:` (Pixel 5), the app's address (`page.goto("./")`, an API client's base), the window,
the time zone and language (UTC, en-US), and the timeouts (an action 10 s, a page 15 s, a check 10 s; E2E 15 s,
30 s). Each browser context follows the test's deadline (src/reporting/steps.py).

pytest-playwright's own `--browser` / `--device` / `--base-url` give way to the project's; its artifacts options
(`--tracing`, `--screenshot`, `--video`, `--output`) stay.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import BrowserContext, expect

from src.reporting import projects
from src.reporting.steps import watch
from src.setup.platforms import platforms, url_of

expect.set_options(timeout=projects.Timing().expect_ms)


@pytest.fixture(scope="session", autouse=True)
def delete_output_dir() -> None:
    """pytest-playwright empties test-results/ at every session; a kit run is two sessions (the sign-in smoke first),
    so the runner empties it once per run instead (scripts/pack/python/run.mjs)."""
    return None


@pytest.fixture(scope="session")
def platform(aqa_project: str | None) -> str:
    """The app the test belongs to — its project's (`ui:shop` → shop)."""
    return projects.app_of(aqa_project) if aqa_project else platforms()[0].slug


@pytest.fixture(scope="session")
def browser_name(aqa_project: str | None) -> str:
    return projects.browser_of(aqa_project) if aqa_project else "chromium"


@pytest.fixture(scope="session")
def device(aqa_project: str | None) -> str | None:
    return projects.PHONE if aqa_project and projects.kind_of(aqa_project) == "mobile" else None


@pytest.fixture(scope="session")
def base_url(aqa_project: str | None, platform: str) -> str | None:
    """The project's address: an API project's the app's API, every other the app's web address (None when unset —
    the test that needs it says so)."""
    return _app_url(aqa_project, platform)


def _app_url(aqa_project: str | None, platform: str) -> str | None:
    kind = "api" if aqa_project and projects.layer_of(aqa_project) == "api" else "ui"
    try:
        return url_of(platform, kind)
    except ValueError:
        return None


@pytest.fixture(scope="session")
def browser_context_args(browser_context_args: dict[str, Any], device: str | None, aqa_project: str | None, platform: str) -> dict[str, Any]:
    args = {"ignore_https_errors": True, "timezone_id": "UTC", "locale": "en-US", **browser_context_args}
    address = _app_url(aqa_project, platform)
    if address:
        args["base_url"] = address
    if not device:
        args.setdefault("viewport", {"width": 1280, "height": 720})
    return args


@pytest.fixture
def context(new_context: Callable[..., BrowserContext], aqa_project: str | None) -> BrowserContext:
    timing = projects.timing_of(aqa_project)
    opened = new_context()
    opened.set_default_timeout(timing.action_ms)
    opened.set_default_navigation_timeout(timing.navigation_ms)
    watch(opened)
    return opened


@pytest.fixture
def output_path(pytestconfig: pytest.Config, request: pytest.FixtureRequest) -> str:
    """A failed test's trace and screenshot folder under test-results/: `<spec>-<test>-<project>`, short enough for
    Windows' 260-character paths (pytest-playwright's own name is the whole node id); a retry gets its own."""
    node = request.node
    project = getattr(getattr(node, "callspec", None), "params", {}).get("aqa_project") or ""
    name = re.sub(r"[^a-z0-9]+", "-", f"{Path(str(node.path)).stem.removesuffix('_test')}-{getattr(node, 'originalname', node.name)}-{project}".lower()).strip("-")
    if len(name) > 60:
        name = f"{name[:52]}-{hashlib.sha256(node.nodeid.encode()).hexdigest()[:7]}"
    retry = getattr(node, "execution_count", 1) - 1
    return str(Path(str(pytestconfig.getoption("--output"))).absolute() / (f"{name}-retry{retry}" if retry > 0 else name))
