"""How an app logs in — its ```auth block in specs/project-map.md §Auth, written once by the setup skill's sign-in step,
one per app (`platform: <app>`; an old block without it serves an app that has none of its own). Product knowledge
lives there; this code is the same for every project. No block yet = login not set up: tests run signed out, asking
for a role fails clearly.

API modes (the `api:` line):
  token           a token endpoint, fields from the map (a public client's password grant needs no secret)
  refresh-token   one browser sign-in, then new tokens over HTTP with its refresh token
  session-token   the token the signed-in app keeps in the browser
  session-cookies the signed-in browser's cookies
  login-request   the app's own sign-in request (no OAuth) → a cookie or a token
  key / basic     an API key header / HTTP Basic with the account's login and password
  custom / none   the project's own client (src/setup/auth/project.py) / no credentials
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from src.setup.map_block import read_map_block
from src.setup.platforms import default_platform, env, is_multi_platform, platform_of

SINGLE_ACCOUNT = "user"
API_MODES = ("token", "refresh-token", "session-token", "session-cookies", "login-request", "key", "basic", "custom")
PAIR_KEYS = {"token field", "login body"}
OWN_LINE = re.compile(r"^(login|password|key) (?!(?:url|body|format|header|prefix)$)([a-z0-9-]+)$")
ENV_NAME = re.compile(r"\$\{([A-Z0-9_]+)\}")


@dataclass(frozen=True)
class Account:
    """Who signs in: a role of one app — that app's ```auth block decides how."""

    platform: str
    role: str


@dataclass(frozen=True)
class FormStep:
    """One step of the sign-in form: `fill` a field with the login or password, `click` a button, `wait` for a text."""

    action: str
    target: str
    value: str | None = None


@dataclass(frozen=True)
class StorageField:
    """A value the signed-in app keeps in its storage: `localStorage oidc.user:* access_token` (a JSON entry, read its
    field) or `localStorage auth-token` (no field: the entry's value is the token itself)."""

    storage: str
    key: str
    field: str | None = None


@dataclass
class UiLogin:
    mode: str = "none"
    start: str = "/"
    steps: list[FormStep] = field(default_factory=list)
    signed_in_url: str | None = None
    signed_in_text: str | None = None
    members_only: str | None = None
    login: str = ""
    password: str = ""


@dataclass
class ApiLogin:
    mode: str = "none"
    session_token: StorageField | None = None
    refresh_token: StorageField | None = None
    token_url: str | None = None
    token_fields: list[tuple[str, str]] = field(default_factory=list)
    login_url: str | None = None
    login_body: list[tuple[str, str]] = field(default_factory=list)
    login_format: str = "json"
    session_from_json: str | None = None
    key_header: str = "X-Api-Key"
    key: str | None = None
    key_prefix: str | None = None


@dataclass
class AuthConfig:
    configured: bool
    roles: list[str] = field(default_factory=list)
    accounts: dict[str, dict[str, str]] = field(default_factory=dict)
    default_role: str = "none"
    ui: UiLogin = field(default_factory=UiLogin)
    api: ApiLogin = field(default_factory=ApiLogin)
    session_check: str | None = None
    session_max_age_minutes: float = 30
    tenants: str | None = None


def _storage_field(text: str | None) -> StorageField | None:
    match = re.fullmatch(r"(localStorage|sessionStorage) (\S+)(?: (\S+))?", text or "")
    return StorageField(match.group(1), match.group(2), match.group(3)) if match else None


def _pairs(lines: list[str] | None) -> list[tuple[str, str]]:
    """One field per line, so a value with spaces (an OAuth scope list) stays whole."""
    return [(line.split("=", 1)[0].strip(), line.split("=", 1)[1].strip() if "=" in line else "") for line in lines or []]


def _parse_step(text: str) -> FormStep:
    fill = re.fullmatch(r'fill (?:"([^"]+)"|(password)) with (login|password)', text)
    if fill:
        return FormStep("fill", fill.group(1) or "password", fill.group(3))
    click = re.fullmatch(r'click "([^"]+)"', text)
    if click:
        return FormStep("click", click.group(1))
    wait = re.fullmatch(r'wait for "([^"]+)"', text)
    if wait:
        return FormStep("wait", wait.group(1))
    raise ValueError(
        f'Unknown login step "{text}" in specs/project-map.md §Auth — use: fill "<field>" with login|password · '
        'fill password with password · click "<button>" · wait for "<text>"'
    )


def _field_of(pair: str) -> str:
    return pair.split("=", 1)[0].strip()


def _sign_in_block(platform: str, seen: tuple[str, ...] = ()) -> dict[str, list[str]] | None:
    """The app's ```auth block. `sign-in like: <app>` takes that app's block and replaces only what this one writes."""
    own = read_map_block("auth", platform)
    like = (own or {}).get("sign-in like", [None])[0]
    if not own or not like:
        return own
    if like == platform or like in seen:
        raise ValueError(f'specs/project-map.md §Auth: "sign-in like:" goes round in a circle ({" → ".join([*seen, platform, like])})')
    base = _sign_in_block(like, (*seen, platform))
    if not base:
        raise ValueError(f'specs/project-map.md §Auth: {platform} signs in like "{like}", which has no auth block of its own')
    merged = {key: list(values) for key, values in base.items() if key != "platform"}
    for key, values in own.items():
        if key == "sign-in like":
            continue
        if key not in PAIR_KEYS:
            merged[key] = values
            continue
        replaced = {_field_of(pair) for pair in values}
        merged[key] = [pair for pair in merged.get(key, []) if _field_of(pair) not in replaced] + values
    return merged


_cache: dict[str, AuthConfig] = {}  # memo: each app's ```auth block


def clear_cache() -> None:
    _cache.clear()


def auth_config(platform: str | None = None) -> AuthConfig:
    platform = platform or default_platform()
    known = _cache.get(platform)
    if known:
        return known
    entries = _sign_in_block(platform)

    def one(key: str) -> str | None:
        return (entries or {}).get(key, [None])[0]

    listed = [role.strip() for role in (one("roles") or "").split(",") if role.strip()]
    signs_in = any(mode is not None and mode != "none" for mode in (one("ui"), one("api")))
    accounts: dict[str, dict[str, str]] = {}
    for key, values in (entries or {}).items():
        own = OWN_LINE.match(key)
        if own:
            accounts.setdefault(own.group(2), {})[own.group(1)] = values[0]
    base = listed or ([SINGLE_ACCOUNT] if signs_in else [])
    roles = base + [role for role in accounts if role not in base]
    signed_in = one("signed in when") or ""
    session_from = one("session from") or "cookie"
    ui_line = platform_of(platform).ui
    url = re.fullmatch(r"url starts with (.+)", signed_in)
    text = re.fullmatch(r'text "([^"]+)"', signed_in)
    ui_mode = one("ui") or ""
    api_mode = one("api") or ""
    config = AuthConfig(
        configured=entries is not None,
        roles=roles,
        accounts=accounts,
        default_role=one("default role") or (roles[0] if roles else "none"),
        ui=UiLogin(
            mode=ui_mode if ui_mode in ("form", "custom") else "none",
            # No `start:` line → the app's own web address (its UI row's .env name), never a bare "/".
            start=one("start") or (f"${{{ui_line}}}" if ui_line else "/"),
            steps=[_parse_step(step) for step in (entries or {}).get("step", [])],
            signed_in_url=url.group(1) if url else None,
            signed_in_text=text.group(1) if text else None,
            members_only=one("members only"),
            login=one("login") or "",
            password=one("password") or "",
        ),
        api=ApiLogin(
            mode=api_mode if api_mode in API_MODES else "none",
            session_token=_storage_field(one("session token")),
            refresh_token=_storage_field(one("refresh token")),
            token_url=one("token url"),
            token_fields=_pairs((entries or {}).get("token field")),
            login_url=one("login url"),
            login_body=_pairs((entries or {}).get("login body")),
            login_format="form" if one("login format") == "form" else "json",
            session_from_json=session_from[5:].strip() if session_from.startswith("json ") else None,
            key_header=one("key header") or "X-Api-Key",
            key=one("key"),
            key_prefix=one("key prefix"),
        ),
        session_check=one("session check"),
        session_max_age_minutes=float(one("session max age") or 30),
        tenants=one("tenants"),
    )
    _cache[platform] = config
    return config


def sign_in_roles(platform: str, roles: list[str]) -> list[str]:
    """The accounts the sign-in smoke checks (its own project, sign-in:<app> — nothing waits for it; "is the stand
    alive?" is the stand smoke's): the first only, unless `npm run auth:sign-in -- <app> <role|all>` asks for others
    (AQA_SIGN_IN=<app>:<role|all>)."""
    app, _, asked = os.environ.get("AQA_SIGN_IN", "").partition(":")
    if app != platform or not asked:
        return roles[:1]
    if asked == "all":
        return roles
    named = [role for role in roles if role == asked or (asked == SINGLE_ACCOUNT and len(roles) == 1)]
    if not named:
        raise ValueError(f'npm run auth:sign-in: {platform} has no role "{asked}" — its roles: {", ".join(roles)} (specs/project-map.md §Auth)')
    return named


def who(account: Account) -> str:
    """How messages name an account: "The test account" (or "The test client" for an API-only app) when the app has no
    roles; the app too when the map lists several."""
    config = auth_config(account.platform)
    app = f" of {account.platform}" if is_multi_platform() else ""
    if account.role != SINGLE_ACCOUNT or len(config.roles) != 1:
        return f'Role "{account.role}"{app}'
    return f"{'The test client' if config.ui.mode == 'none' else 'The test account'}{app}"


def _env_form(role: str) -> str:
    return role.upper().replace("-", "_")


def require_role(account: Account) -> Account:
    """The account, if the app's block lists its role — otherwise a readable error (login not set up / unknown role)."""
    config = auth_config(account.platform)
    block = f"specs/project-map.md §Auth (the block with platform: {account.platform})" if is_multi_platform() else "specs/project-map.md §Auth"
    if not config.configured:
        app = f" for {account.platform}" if is_multi_platform() else " for this project"
        raise ValueError(f"Login is not set up{app} yet — run the setup skill (/setup); it sets up how tests log in ({block})")
    if account.role not in config.roles:
        if config.roles == [SINGLE_ACCOUNT]:
            role = _env_form(account.role)
            raise ValueError(
                f'Role "{account.role}" — this app signs in with one test account; another account is added to {block} with lines of its own: '
                f"login {account.role}: ${{<APP>_{role}_LOGIN}}, password {account.role}: ${{<APP>_{role}_PASSWORD}}"
            )
        raise ValueError(f'Role "{account.role}" is not listed in {block} (roles: {", ".join(config.roles) or "none"})')
    return account


def env_names(template: str, role: str | None = None) -> list[str]:
    """The `.env` names a template needs for a role (`${APP_<ROLE>_PASSWORD}` → `APP_MANAGER_PASSWORD`)."""
    with_role = template.replace("<ROLE>", _env_form(role)) if role else template
    return ENV_NAME.findall(with_role)


def for_account(template: str, account: Account) -> str:
    """A template as a role with an account of its own reads it: the first account's login, password or key becomes
    the role's — in the form, the token request's fields and the sign-in request's body alike."""
    config = auth_config(account.platform)
    own = config.accounts.get(account.role)
    if not own:
        return template
    first = {"login": config.ui.login, "password": config.ui.password, "key": config.api.key or ""}
    for part in ("login", "password", "key"):
        if first[part] and own.get(part):
            template = template.replace(first[part], own[part])
    return template


def resolve_all(templates: list[str], account: Account | None = None) -> list[str]:
    """Templates with `${NAME}` and `<ROLE>` → values from `.env`. Every variable still missing is named at once."""
    role = account.role if account else None
    if account:
        templates = [for_account(template, account) for template in templates]
    values = env()
    missing = list(dict.fromkeys(name for template in templates for name in env_names(template, role) if not values.get(name)))
    if missing:
        raise ValueError(f"{who(account) if account else 'Login'} needs {', '.join(missing)} in .env (names from specs/project-map.md §Auth)")
    resolved = []
    for template in templates:
        with_role = template.replace("<ROLE>", _env_form(role)) if role else template
        resolved.append(ENV_NAME.sub(lambda match: values[match.group(1)], with_role))
    return resolved


def resolve(template: str, account: Account | None = None) -> str:
    return resolve_all([template], account)[0]


def missing_credentials(account: Account) -> list[str]:
    """The `.env` names an account signs in with — its login, password and key, and the token request's and sign-in
    request's fields — that this machine's .env leaves empty. Addresses are not among them: a missing address is the
    stand smoke's to name."""
    config = auth_config(account.platform)
    lines = [config.ui.login, config.ui.password, config.api.key or "", *(value for _, value in [*config.api.token_fields, *config.api.login_body])]
    templates = [for_account(line, account) for line in lines if line]
    values = env()
    names = dict.fromkeys(name for template in templates for name in env_names(template, account.role))
    return [name for name in names if not values.get(name, "").strip()]
