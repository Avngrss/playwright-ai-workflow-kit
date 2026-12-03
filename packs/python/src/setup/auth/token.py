"""How API tests get their credentials without a project-specific client — every mode of the map's `api:` line except
`session-cookies` (the browser's cookies) and `custom`."""

from __future__ import annotations

import base64
import json
import re
from typing import Any
from urllib.parse import urlsplit

from src.setup.auth.auth_config import Account, StorageField, auth_config, resolve, resolve_all, who
from src.setup.runtime import playwright

StorageState = dict[str, Any]


class CredentialsRefused(RuntimeError):
    """A sign-in the server refused because of the account's credentials — the caller pauses further attempts."""


class ServerRefused(RuntimeError):
    """A definite "no" from the server about the configuration (a client, a grant, a scope) — asking again cannot help."""


TOKEN_ERRORS = {
    "invalid_client": "The client id or client secret is wrong — check them in .env",
    "unauthorized_client": "This client may not get tokens this way — the auth setup step picks another source",
    "invalid_grant": "The login or password is wrong, the account is locked, or the refresh token expired — check .env",
    "invalid_scope": "A requested scope is not allowed for this client — check the scope token field",
    "unsupported_grant_type": "The identity provider does not allow this grant — the auth setup step picks another source",
}


def _plain_token(raw: str, key: str, line: str) -> str:
    """An entry that IS the token — kept as it is, or as a JSON string (`"eyJ…"`); a JSON object needs its field named."""
    text = raw.strip()
    if not text:
        raise RuntimeError(f'The "{key}" entry is empty — the login did not finish (is the user signed in?)')
    parsed: Any = text
    if text[0] in '[{"':
        try:
            parsed = json.loads(text)
        except ValueError:
            return text
    if isinstance(parsed, str) and parsed:
        return parsed
    raise RuntimeError(f'The "{key}" entry holds JSON, not a token — name its field: "{line}: <storage> {key} <field>" (specs/project-map.md §Auth)')


def _from_session(state: StorageState, config: StorageField, line: str) -> str:
    pattern = re.compile("^" + ".*".join(re.escape(part) for part in config.key.split("*")) + "$")
    entries = [item for origin in state.get("origins", []) for item in origin.get("localStorage", [])]
    entry = next((item for item in entries if pattern.match(item["name"])), None)
    if entry is None:
        raise RuntimeError(f'No "{config.key}" entry in the session\'s storage — the login did not finish (is the user signed in?)')
    if config.field is None:
        return _plain_token(entry["value"], config.key, line)
    value = json.loads(entry["value"]).get(config.field)
    if not isinstance(value, str):
        raise RuntimeError(f'The "{config.key}" entry has no "{config.field}" (specs/project-map.md §Auth, "{line}:")')
    return value


def token_from_session(state: StorageState, platform: str) -> str:
    config = auth_config(platform).api.session_token
    if not config:
        raise RuntimeError('specs/project-map.md §Auth needs a "session token:" line (where the signed-in app keeps its token)')
    return _from_session(state, config, "session token")


def refresh_token_from_session(state: StorageState, platform: str) -> str:
    config = auth_config(platform).api.refresh_token
    if not config:
        raise RuntimeError('specs/project-map.md §Auth: "api: refresh-token" needs a "refresh token:" line')
    return _from_session(state, config, "refresh token")


def cookies_from_session(state: StorageState, to: str | None = None) -> str:
    """The session's cookies as one Cookie header — only those a browser would send to `to` (an identity provider's
    cookies of the same name would otherwise reach the API too); none of them for that host → all."""
    host = urlsplit(to).hostname if to else None

    def sent(domain: str) -> bool:
        return not host or host == domain.lstrip(".") or (domain.startswith(".") and host.endswith(domain))

    cookies = state.get("cookies", [])
    chosen = [cookie for cookie in cookies if sent(cookie.get("domain", ""))] or cookies
    return "; ".join(f"{cookie['name']}={cookie['value']}" for cookie in chosen)


def token_from_endpoint(account: Account, extra: dict[str, str] | None = None) -> dict[str, str | None]:
    """A token from the identity provider's token endpoint: the map's `token field:` lines (values from .env), plus
    `extra` (a refresh token's grant). `{"access": …, "refresh": …}`."""
    config = auth_config(account.platform)
    if not config.api.token_url or not config.api.token_fields:
        raise RuntimeError('specs/project-map.md §Auth needs "token url:" and "token field:" lines for this API mode')
    form: dict[str, str | float | bool] = {**{name: resolve(value, account) for name, value in config.api.token_fields}, **(extra or {})}
    with playwright() as pw:
        context = pw.request.new_context(ignore_https_errors=True)
        try:
            response = context.post(resolve(config.api.token_url, account), form=form)
            try:
                body = response.json()
            except Exception:  # noqa: BLE001 — not JSON: no token in it
                body = {}
            body = body if isinstance(body, dict) else {}
            if body.get("access_token"):
                return {"access": body["access_token"], "refresh": body.get("refresh_token")}
            error = body.get("error")
            reason = ": ".join(str(part) for part in (error, body.get("error_description")) if part) or "no access_token in the answer"
            message = (
                f"{who(account)} got no token from the token endpoint — {response.status} {reason}. "
                + TOKEN_ERRORS.get(str(error or ""), "Check the token fields in specs/project-map.md §Auth and their values in .env")
                + ("" if config.ui.mode == "none" else ". UI tests are not affected")
            )
        finally:
            context.dispose()
    if error == "invalid_grant" and form.get("grant_type") == "password":
        raise CredentialsRefused(message)
    raise ServerRefused(message) if error and error != "invalid_grant" else RuntimeError(message)


def headers_from_login_request(account: Account) -> dict[str, str]:
    """The app's own sign-in request (`login url:` + `login body:` lines) → a Cookie or a bearer header."""
    api = auth_config(account.platform).api
    if not api.login_url or not api.login_body:
        raise RuntimeError('specs/project-map.md §Auth: "api: login-request" needs "login url:" and "login body:" lines')
    body: dict[str, str | float | bool] = {name: resolve(value, account) for name, value in api.login_body}
    url = resolve(api.login_url, account)
    path = urlsplit(url).path
    with playwright() as pw:
        context = pw.request.new_context(ignore_https_errors=True)
        try:
            response = context.post(url, form=body) if api.login_format == "form" else context.post(url, data=body)
            if response.status in (400, 401, 403):
                raise CredentialsRefused(f"{who(account)} was not signed in by {path} — {response.status}. Check its login and password in .env")
            if not response.ok:
                raise RuntimeError(f"{path} answered {response.status} to the sign-in request")
            if api.session_from_json is None:
                cookies = "; ".join(f"{cookie.get('name')}={cookie.get('value')}" for cookie in context.storage_state().get("cookies", []))
                if not cookies:
                    raise RuntimeError(f'{path} signed {who(account).lower()} in but set no cookie — "session from:" should name the token in the answer')
                return {"Cookie": cookies}
            try:
                answer: Any = response.json()
            except Exception:  # noqa: BLE001
                answer = {}
            for key in api.session_from_json.split("."):
                answer = answer.get(key) if isinstance(answer, dict) else None
            if not isinstance(answer, str):
                raise RuntimeError(f'The sign-in answer has no "{api.session_from_json}" — check "session from:" in specs/project-map.md §Auth')
            return {"Authorization": f"Bearer {answer}"}
        finally:
            context.dispose()


def key_headers(account: Account) -> dict[str, str]:
    """`api: key` — one header with a key from .env (`key header:`, `key:`, optional `key prefix:`)."""
    api = auth_config(account.platform).api
    if not api.key:
        raise RuntimeError('specs/project-map.md §Auth: "api: key" needs a "key:" line naming the .env variable')
    key = resolve(api.key, account)
    return {api.key_header: f"{api.key_prefix} {key}" if api.key_prefix else key}


def basic_headers(account: Account) -> dict[str, str]:
    """`api: basic` — HTTP Basic with the account's `login:` and `password:` from .env."""
    ui = auth_config(account.platform).ui
    login, password = resolve_all([ui.login, ui.password], account)
    return {"Authorization": "Basic " + base64.b64encode(f"{login}:{password}".encode()).decode()}
