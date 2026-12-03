"""Signed-in browser sessions: one sign-in per app and role, shared by all workers and reused across runs (state/) while
the server still accepts it; a refused sign-in is never repeated with the same login and password — repeated wrong
passwords lock test accounts."""

from __future__ import annotations

import base64
import importlib
import json
import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, TypeVar

from src.setup.auth.auth_config import Account, auth_config, require_role, resolve, who
from src.setup.auth.form_login import StorageState, form_login, sign_in_on_page
from src.setup.auth.state import clear_refused, forget_state, mark_refused, read_state, state_file, throw_if_paused, with_lock, write_state
from src.setup.auth.token import cookies_from_session, token_from_session
from src.setup.runtime import playwright

if TYPE_CHECKING:
    from playwright.sync_api import Browser, Page

REUSE_MARGIN_S = 5 * 60
JWT = re.compile(r"eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+")
# API modes whose credentials are the browser session's own — only such a session can be checked through the API.
SESSION_MODES = ("session-token", "session-cookies", "refresh-token")
REFUSED = "did not get signed in"
T = TypeVar("T")


@dataclass
class _Held:
    state: StorageState
    until: float


_sessions: dict[tuple[str, str], _Held] = {}  # memo: each account's session in this process


def project_login() -> Any:
    """`ui: custom` / `api: custom`: src/setup/auth/project.py with `browser_session(browser, role, platform)` and
    `api_headers(browser, role, platform)` — written or ported once, reviewed."""
    try:
        return importlib.import_module("src.setup.auth.project")
    except ModuleNotFoundError:
        raise RuntimeError('specs/project-map.md §Auth says "custom" but src/setup/auth/project.py is missing — the auth setup step writes it') from None


def seconds_left(token: str) -> float | None:
    """Seconds a JWT may still be reused: until it expires, less a margin — 5 minutes, or a fifth of the life of a
    shorter token; None for a token that is not a JWT."""
    try:
        part = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    except (IndexError, ValueError):
        return None
    if not isinstance(claims, dict) or not claims.get("exp"):
        return None
    exp, iat = claims["exp"], claims.get("iat")
    margin = min(REUSE_MARGIN_S, math.floor((exp - iat) / 5)) if iat else REUSE_MARGIN_S
    return exp - margin - math.floor(time.time())


def usable_until(token: str | None, platform: str) -> float:
    """Until when credentials may be reused (epoch seconds): a JWT's expiry less the margin, else the session max age."""
    left = seconds_left(token) if token else None
    return time.time() + (left if left is not None else auth_config(platform).session_max_age_minutes * 60)


def _session_token(state: StorageState, platform: str) -> str | None:
    if not auth_config(platform).api.session_token:
        return None
    try:
        return token_from_session(state, platform)
    except (RuntimeError, ValueError):
        return None


def _life_token(state: StorageState, platform: str) -> str | None:
    """The JWT a saved session lives by: the map's `session token:`, else the first one the app keeps."""
    named = _session_token(state, platform)
    if named:
        return named
    kept = [entry["value"] for origin in state.get("origins", []) for entry in origin.get("localStorage", [])] + [cookie["value"] for cookie in state.get("cookies", [])]
    for value in kept:
        found = JWT.search(value)
        if found and seconds_left(found.group(0)) is not None:
            return found.group(0)
    return None


def _still_accepted(state: StorageState, platform: str) -> bool:
    """The server still accepts the session — a redeploy, a changed password or a revoke kills it early."""
    config = auth_config(platform)
    if not config.session_check or config.api.mode not in SESSION_MODES:
        return True
    token = _session_token(state, platform)
    try:
        url = resolve(config.session_check)
        headers = {"Authorization": f"Bearer {token}"} if token else {"Cookie": cookies_from_session(state, url)}
        with playwright() as pw:
            context = pw.request.new_context(ignore_https_errors=True)
            try:
                return context.get(url, headers=headers).status not in (401, 403)
            finally:
                context.dispose()
    except Exception:  # noqa: BLE001 — the check could not run: the session is kept
        return True


def _cached_session(account: Account) -> StorageState | None:
    state = read_state(account, "session")
    if not isinstance(state, dict):
        return None
    if auth_config(account.platform).api.session_token and not _session_token(state, account.platform):
        return None  # a cached session without its token is not a session
    life = _life_token(state, account.platform)
    left = seconds_left(life) if life else None
    age = time.time() - state_file(account, "session").stat().st_mtime
    fresh = left > 0 if left is not None else age < auth_config(account.platform).session_max_age_minutes * 60
    return state if fresh and _still_accepted(state, account.platform) else None


def _login(browser: Browser, account: Account) -> StorageState:
    """One worker signs the account in; the others wait for it and take the session it saved, or its refusal."""

    def work() -> StorageState:
        throw_if_paused(account)
        meanwhile = _cached_session(account)
        if meanwhile:
            return meanwhile
        try:
            if auth_config(account.platform).ui.mode == "custom":
                state = project_login().browser_session(browser, account.role, account.platform)
            else:
                state = form_login(browser, account)
        except Exception as error:
            # Only a refused login pauses further attempts — a network error or a slow stand must not.
            if REFUSED in str(error):
                mark_refused(account, str(error))
            raise
        clear_refused(account)
        write_state(account, "session", state)
        return state

    return with_lock(account, "login", work)


def browser_session(browser: Browser | Callable[[], Browser], account: Account) -> StorageState:
    """The account's signed-in browser session (a `storage_state`), shared by the run's workers and the next runs."""
    require_role(account)
    if auth_config(account.platform).ui.mode == "none":
        raise RuntimeError("specs/project-map.md §Auth has no UI login (ui: none) — this account cannot open the app signed in")
    key = (account.platform, account.role)
    held = _sessions.get(key)
    if held and time.time() < held.until:
        return held.state
    state = _cached_session(account) or _login(browser() if callable(browser) else browser, account)
    _sessions[key] = _Held(state, usable_until(_life_token(state, account.platform), account.platform))
    return state


def forget_session(account: Account) -> None:
    """Drops the account's browser session here and on disk, so the next browser_session signs in anew."""
    _sessions.pop((account.platform, account.role), None)
    forget_state(account, "session")


def _guarded(account: Account, sign_in: Callable[[], T]) -> T:
    """A sign-in that is not the shared one: it never repeats refused credentials, and a refusal pauses the account."""
    throw_if_paused(account)
    try:
        result = sign_in()
    except Exception as error:
        if REFUSED in str(error):
            mark_refused(account, str(error))
        raise
    clear_refused(account)
    return result


def _form_only(account: Account, what: str) -> None:
    require_role(account)
    mode = auth_config(account.platform).ui.mode
    if mode != "form":
        how = "with no web UI" if mode == "none" else "with the project's own login code"
        raise RuntimeError(f"{who(account)} signs in {how} (ui: {mode}) — {what} runs the map's form steps only")


def own_session(browser: Browser, account: Account) -> StorageState:
    """A session of the test's own (`@use(session="own")`): a fresh sign-in, neither taken from nor saved to the shared
    one — signing out, changing the password or ending sessions in it leaves every other test signed in."""
    _form_only(account, "a session of its own")
    return _guarded(account, lambda: form_login(browser, account))


def sign_in_here(page: Page, account: Account) -> None:
    """Signs in on the test's own page — the `sign_in` fixture of a test that starts signed out."""
    _form_only(account, "signing in as a test step")
    _guarded(account, lambda: sign_in_on_page(page, account))
