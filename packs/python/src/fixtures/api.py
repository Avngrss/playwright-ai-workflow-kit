"""API layer. `api_request_context` targets the test's app's API (its address from .env, by the name in the map —
specs never read the environment) whatever project runs, so UI specs that need API preconditions hit the API, not the
UI app. Paths are relative to it (`items/42`, no leading slash). Bound clients built on it (agents/rules/api.md) go to
the app's own src/fixtures/<app>/data.py, never here; the signed-in role's headers come from src/fixtures/auth.py
(`auth_headers`).
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

import pytest
from playwright.sync_api import APIRequestContext, Playwright

from src.setup.platforms import missing_url, url_of

# The undos a running test has not run yet (src/fixtures/data.py `cleanup`), run before its API context closes.
PENDING_UNDOS = pytest.StashKey[Callable[[], Any]]()
# What must happen before a test's first undo runs, wherever the undos run (src/fixtures/pages.py: a known bug's screens).
BEFORE_UNDOS = pytest.StashKey[Callable[[], Any]]()


@pytest.fixture
def api_request_context(playwright: Playwright, platform: str, request: pytest.FixtureRequest) -> Iterator[APIRequestContext]:
    base = url_of(platform, "api")
    if not base:
        raise RuntimeError(missing_url(platform, "api"))
    context = playwright.request.new_context(base_url=base.rstrip("/") + "/", ignore_https_errors=True)
    yield context
    pending = request.node.stash.get(PENDING_UNDOS, None)
    if pending is not None:
        pending()
    context.dispose()


@pytest.fixture
def bare_api(playwright: Playwright) -> Iterator[APIRequestContext]:
    """No base address and no credentials, for full URLs (the template smokes; TS: Playwright's `request`)."""
    context = playwright.request.new_context(ignore_https_errors=True)
    yield context
    context.dispose()
