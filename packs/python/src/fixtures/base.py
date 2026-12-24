"""The base of the fixture chain: pytest-playwright's browser fixtures, set by the test's project (src/reporting/
projects.py) the way the TypeScript pack's playwright.config.ts sets each project — its browser (`firefox:shop` runs
Firefox), the phone of `mobile:` (Pixel 5), the app's address (`page.goto("./")`, an API client's base), the window,
the app's time zone and language (the map's ```app-wide `timezone:` / `locale:`; UTC and en-US without them), the
attribute its elements carry for tests (`test id:`), and the timeouts (an action 10 s, a page 15 s, a check 10 s; E2E
15 s, 30 s). Each browser context follows the test's deadline (src/reporting/steps.py) and starts with the session the
auth layer gives it (`storage_state`, src/fixtures/auth.py).

pytest-playwright's own `--browser` / `--device` / `--base-url` give way to the project's; its artifacts options
(`--tracing`, `--screenshot`, `--video`, `--output`) stay; its trace takes each step's aria snapshot too
(record_aria_snapshots), as the TypeScript pack's does. The session's Playwright is the one support code uses
(src/setup/runtime.py).
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

import pytest
from playwright.sync_api import BrowserContext, Playwright, expect

from src.reporting import projects
from src.reporting.plugin import output_folder
from src.reporting.steps import watch
from src.setup import runtime
from src.setup.app_wide import test_id_of, zone_and_locale_of
from src.setup.browsers_path import prefer_os_cache_over_sandbox
from src.setup.network import skip_ipv6_lookup_when_asked
from src.setup.platforms import platforms, url_of

prefer_os_cache_over_sandbox()
skip_ipv6_lookup_when_asked()


def record_aria_snapshots() -> None:
    """pytest-playwright starts each context's trace (`--tracing`) with DOM snapshots and has no option for more: its
    start call gets `aria_snapshots=True` too, so trace:read says what each step changed on the page, as the TypeScript
    pack's trace does (playwright.config.ts). Another pytest-playwright without that recorder: the trace stays as it is."""
    try:
        from pytest_playwright.pytest_playwright import ArtifactsRecorder
    except ImportError:
        return
    original = getattr(ArtifactsRecorder, "on_did_create_browser_context", None)
    if original is None or getattr(original, "aqa_aria", False):
        return

    def on_did_create_browser_context(self: Any, context: BrowserContext) -> None:
        tracing = context.tracing
        start = tracing.start

        def with_aria(**options: Any) -> Any:
            return start(**options, aria_snapshots=True)

        setattr(tracing, "start", with_aria)
        try:
            original(self, context)
        finally:
            delattr(tracing, "start")

    setattr(on_did_create_browser_context, "aqa_aria", True)
    setattr(ArtifactsRecorder, "on_did_create_browser_context", on_did_create_browser_context)


record_aria_snapshots()
expect.set_options(timeout=projects.Timing().expect_ms)


@pytest.fixture(scope="session", autouse=True)
def delete_output_dir() -> None:
    """pytest-playwright empties test-results/ at every session; a kit run is two sessions (the sign-in smoke first),
    so the runner empties it once per run instead (scripts/pack/python/run.mjs)."""
    return None


@pytest.fixture(scope="session", autouse=True)
def kit_playwright(playwright: Playwright) -> Iterator[Playwright]:
    """The session's Playwright, for the support code that signs in, sends undos and reads answers."""
    runtime.bind(playwright)
    yield playwright
    runtime.unbind(playwright)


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
    zone, locale = zone_and_locale_of(platform)
    args = {"ignore_https_errors": True, "timezone_id": zone, "locale": locale, **browser_context_args}
    address = _app_url(aqa_project, platform)
    if address:
        args["base_url"] = address
    if not device:
        args.setdefault("viewport", {"width": 1280, "height": 720})
    return args


@pytest.fixture
def storage_state() -> dict[str, Any] | None:
    """The session a test's browser starts with — none here; the auth layer gives the signed-in one."""
    return None


def prepared(context: BrowserContext, aqa_project: str | None) -> BrowserContext:
    """A context of the test: the project's timeouts, shrunk to the test's deadline."""
    timing = projects.timing_of(aqa_project)
    context.set_default_timeout(timing.action_ms)
    context.set_default_navigation_timeout(timing.navigation_ms)
    watch(context)
    return context


@pytest.fixture
def context(new_context: Callable[..., BrowserContext], aqa_project: str | None, platform: str, playwright: Playwright, storage_state: dict[str, Any] | None) -> BrowserContext:
    # The app's attribute for get_by_test_id: Python Playwright reads it when a locator is made.
    playwright.selectors.set_test_id_attribute(test_id_of(platform))
    return prepared(new_context(**({"storage_state": storage_state} if storage_state is not None else {})), aqa_project)


@pytest.fixture
def output_path(pytestconfig: pytest.Config, request: pytest.FixtureRequest) -> str:
    """A failed test's trace and screenshot folder under test-results/: `<spec>-<test>-<project>`, short enough for
    Windows' 260-character paths (pytest-playwright's own name is the whole node id); a retry gets its own."""
    return output_folder(request.node, str(pytestconfig.getoption("--output")))
