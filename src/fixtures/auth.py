"""Who a test is signed in as. Every test runs as its app's default role (specs/project-map.md §Auth) unless it says
`@use(role="<role>")` on itself or its class; `"none"` = signed out. UI tests start signed in (`storage_state`, as
`session` says), API tests send `auth_headers`. Nothing here knows how an app logs in — that is src/setup/auth/,
configured by the app's ```auth block.

How a test's browser is signed in (`@use(session=…)`):
    "shared"     (default) the account's session, signed in once and shared by every test of the run
    "own"        a fresh sign-in of its own, never shared — for a test that signs out, changes the password or ends
                 sessions: doing that to the shared session would sign every test running alongside out
    "signed-out" no session; the test signs in itself with `sign_in()` (a sign-in or sign-out case)
"""

from __future__ import annotations

import os
from typing import Any

import pytest

from src.reporting.run_summary import NO_CREDENTIALS
from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import Account, auth_config, missing_credentials, require_role, who
from src.setup.auth.browser_session import browser_session, own_session

SESSIONS = ("shared", "own", "signed-out")


def _used(request: pytest.FixtureRequest, key: str) -> str | None:
    """The nearest `@use(…)` that says `key` — the test's own, then its class's."""
    for mark in request.node.iter_markers("aqa_use"):
        value = mark.kwargs.get(key)
        if value is not None:
            return str(value)
    return None


def asked_role(role: str, platform: str) -> str:
    """The role a test runs as: its own, else the app's default — "none" for a public app; before login is set up,
    none to fall back on."""
    config = auth_config(platform)
    return role or (config.default_role if config.configured else "")


def account_of(platform: str, role: str) -> Account:
    """The account a test runs as — a role asked for before login is set up, or not listed, fails here, never signed out
    silently. Credentials differ from machine to machine: a role this .env has none for is skipped with the names to
    fill, never a sign-in that fails every test of it. Failed with the names instead: on CI (the secrets are the job's)
    and when `npm run auth:sign-in` asked for the account (AQA_SIGN_IN)."""
    account = require_role(Account(platform, role))
    skips = not os.environ.get("CI") and not os.environ.get("AQA_SIGN_IN")
    missing = missing_credentials(account) if skips else []
    if missing:
        pytest.skip(f"{NO_CREDENTIALS} {who(account)} needs {', '.join(missing)} in .env (npm run auth:check)")
    return account


@pytest.fixture
def role(request: pytest.FixtureRequest) -> str:
    """The test's `@use(role=…)`; "" = the app's default role."""
    return _used(request, "role") or ""


@pytest.fixture
def session(request: pytest.FixtureRequest) -> str:
    chosen = _used(request, "session") or "shared"
    if chosen not in SESSIONS:
        raise ValueError(f'@use(session="{chosen}") — a session is one of: {", ".join(SESSIONS)}')
    return chosen


@pytest.fixture
def storage_state(role: str, session: str, platform: str, request: pytest.FixtureRequest) -> dict[str, Any] | None:
    """The signed-in session of the test's browser. An API spec gets none (its headers: `auth_headers`), so API tests
    never depend on the login page. A role asked for before login is set up, or not listed, fails here — never signed
    out silently. The browser is started only when a sign-in needs one."""
    asked = asked_role(role, platform)
    if asked in ("", "none") or session == "signed-out" or "/tests/api/" in str(request.node.path).replace("\\", "/"):
        return None
    account = account_of(platform, asked)
    if auth_config(platform).ui.mode == "none":
        return None  # no UI login (an API-only app): the browser simply has no session
    browser = request.getfixturevalue("browser")
    return own_session(browser, account) if session == "own" else browser_session(browser, account)


@pytest.fixture
def auth_headers(role: str, platform: str, request: pytest.FixtureRequest) -> dict[str, str]:
    """The headers the test's role sends with API requests ({} signed out)."""
    asked = asked_role(role, platform)
    if asked in ("", "none"):
        return {}
    return api_headers(lambda: request.getfixturevalue("browser"), account_of(platform, asked))
