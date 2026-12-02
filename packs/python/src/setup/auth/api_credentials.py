"""The headers API requests send, made the way the app's `api:` line says. A browser is opened only by the modes that
sign in through one — the caller passes how to get it, so a token, a key or a refresh token never starts a browser."""

from __future__ import annotations

import hashlib
import json
import re
import time
from collections.abc import Callable
from typing import TYPE_CHECKING

from src.setup.auth.auth_config import Account, auth_config, env_names, require_role
from src.setup.auth.browser_session import browser_session, forget_session, project_login, usable_until
from src.setup.auth.state import clear_refused, forget_state, mark_refused, read_state, throw_if_paused, with_lock, write_state
from src.setup.auth.token import (
    CredentialsRefused,
    ServerRefused,
    basic_headers,
    cookies_from_session,
    headers_from_login_request,
    key_headers,
    refresh_token_from_session,
    token_from_endpoint,
    token_from_session,
)
from src.setup.platforms import env, url_of

if TYPE_CHECKING:
    from playwright.sync_api import Browser

BrowserOnDemand = Callable[[], "Browser"]
REFUSAL_KEPT_S = 10 * 60
_held: dict[tuple[str, str], tuple[dict[str, str], float]] = {}  # memo: each account's API headers, until they expire


def _api_settings(account: Account) -> str:
    """A fingerprint of what the API credentials are made from — the app's api lines and the .env values they name
    (hashed, never stored) — so a saved token or refusal is dropped as soon as either changes."""
    api = auth_config(account.platform).api
    described = json.dumps(api.__dict__, default=lambda value: value.__dict__, sort_keys=True)
    names = env_names(described, account.role)
    values = env()
    return hashlib.sha256(json.dumps([described, [values.get(name, "") for name in names]]).encode()).hexdigest()


def _shared_api_headers(account: Account, make: Callable[[], dict[str, str]]) -> dict[str, str]:
    """API headers made once and shared — in this process, with the other workers and with the next run (state/, until
    shortly before they expire) — under the account's lock, so parallel workers ask the server once. A refusal of the
    account's credentials pauses it; any refusal is kept for ten minutes instead of being asked again per test."""
    key = (account.platform, account.role)
    held = _held.get(key)
    if held and time.time() < held[1]:
        return held[0]
    mode = auth_config(account.platform).api.mode
    settings = _api_settings(account)

    def work() -> dict[str, str]:
        previous = read_state(account, "api")
        if isinstance(previous, dict) and previous.get("mode") == mode and previous.get("settings") == settings and time.time() * 1000 < previous.get("until", 0):
            if previous.get("refusal"):
                raise RuntimeError(previous["refusal"])  # another worker already heard this "no"
            _held[key] = (previous["headers"], previous["until"] / 1000)
            return previous["headers"]
        throw_if_paused(account)
        try:
            headers = make()
        except CredentialsRefused as error:
            mark_refused(account, str(error))
            raise
        except ServerRefused as error:
            write_state(account, "api", {"mode": mode, "settings": settings, "refusal": str(error), "until": (time.time() + REFUSAL_KEPT_S) * 1000})
            raise
        bearer = re.fullmatch(r"Bearer (.+)", headers.get("Authorization", ""))
        until = usable_until(bearer.group(1) if bearer else None, account.platform)
        clear_refused(account)
        write_state(account, "api", {"mode": mode, "settings": settings, "headers": headers, "until": until * 1000})
        _held[key] = (headers, until)
        return headers

    return with_lock(account, "api", work)


def _headers_from_refresh_token(browser: BrowserOnDemand, account: Account) -> dict[str, str]:
    """`api: refresh-token` — a browser signs in once; its refresh token then buys new access tokens over HTTP, run
    after run, until it expires. The latest refresh token is kept (servers rotate them)."""

    def exchange(refresh: str) -> dict[str, str]:
        answer = token_from_endpoint(account, {"grant_type": "refresh_token", "refresh_token": refresh})
        write_state(account, "refresh", {"refreshToken": answer.get("refresh") or refresh})
        return {"Authorization": f"Bearer {answer['access']}"}

    def from_browser() -> dict[str, str]:
        return exchange(refresh_token_from_session(browser_session(browser, account), account.platform))

    saved = read_state(account, "refresh")
    try:
        return exchange(saved["refreshToken"]) if isinstance(saved, dict) and saved.get("refreshToken") else from_browser()
    except Exception as error:
        if "invalid_grant" not in str(error):
            raise
        forget_state(account, "refresh")
        forget_session(account)
        return from_browser()


def api_headers(browser: BrowserOnDemand, account: Account) -> dict[str, str]:
    """The headers the account's API requests send."""
    api = auth_config(account.platform).api
    if api.mode == "none":
        return {}
    if api.mode == "custom":
        require_role(account)
        return project_login().api_headers(browser(), account.role, account.platform)
    if api.mode == "key":
        return key_headers(account)
    if api.mode == "basic":
        return basic_headers(account)
    if api.mode == "token":
        return _shared_api_headers(account, lambda: {"Authorization": f"Bearer {token_from_endpoint(account)['access']}"})
    if api.mode == "refresh-token":
        return _shared_api_headers(account, lambda: _headers_from_refresh_token(browser, account))
    if api.mode == "login-request":
        return _shared_api_headers(account, lambda: headers_from_login_request(account))
    state = browser_session(browser, account)
    if api.mode == "session-token":
        return {"Authorization": f"Bearer {token_from_session(state, account.platform)}"}
    return {"Cookie": cookies_from_session(state, url_of(account.platform, "api"))}
