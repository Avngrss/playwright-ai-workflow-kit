"""Sign-in support that breaks silently: the ```auth block as read, the .env names a role needs, a refused sign-in never
tried again with the same password, the sign-in lock and a lock a killed worker left, a token's reuse window."""

import base64
import json
import time

import pytest

from src.setup.auth.auth_config import Account, auth_config, require_role, resolve_all, sign_in_roles, who
from src.setup.auth.browser_session import seconds_left
from src.setup.auth.state import STATE_DIR, mark_refused, release_left_locks, throw_if_paused, with_lock

FORM = """```auth
platform: shop
ui: form
api: token
roles: manager, member
start: ${SHOP_URL}/sign-in
step: fill "Email" with login
step: fill password with password
step: click "Sign in"
signed in when: url starts with ${SHOP_URL}/home
login: ${SHOP_<ROLE>_LOGIN}
password: ${SHOP_<ROLE>_PASSWORD}
login auditor: ${SHOP_AUDIT_LOGIN}
token url: ${SHOP_URL}/token
token field: grant_type = password
token field: scope = orders read
session max age: 20
```"""


def test_an_auth_block_reads_its_roles_steps_and_further_accounts(home_map):
    home_map(FORM)
    config = auth_config("shop")
    assert config.roles == ["manager", "member", "auditor"], "Listed roles, then a further account's own"
    assert config.default_role == "manager"
    assert [(step.action, step.target, step.value) for step in config.ui.steps] == [("fill", "Email", "login"), ("fill", "password", "password"), ("click", "Sign in", None)]
    assert config.api.token_fields == [("grant_type", "password"), ("scope", "orders read")], "A value with spaces stays whole"
    assert config.ui.signed_in_url == "${SHOP_URL}/home" and config.session_max_age_minutes == 20
    assert who(Account("shop", "manager")) == 'Role "manager"'


def test_a_role_names_every_missing_env_value_at_once_and_an_unknown_role_fails(home_map):
    home_map(FORM, SHOP_URL="https://shop.test")
    with pytest.raises(ValueError, match=r'Role "manager" needs SHOP_MANAGER_LOGIN, SHOP_MANAGER_PASSWORD in \.env'):
        resolve_all(["${SHOP_<ROLE>_LOGIN}", "${SHOP_<ROLE>_PASSWORD}"], Account("shop", "manager"))
    with pytest.raises(ValueError, match=r'Role "guest" is not listed'):
        require_role(Account("shop", "guest"))


def test_a_further_account_reads_the_first_accounts_lines_as_its_own(home_map):
    home_map(FORM, SHOP_AUDIT_LOGIN="audit@shop.test", SHOP_AUDITOR_PASSWORD="pw-audit")
    assert resolve_all(["${SHOP_<ROLE>_LOGIN}"], Account("shop", "auditor")) == ["audit@shop.test"]


def test_the_smoke_checks_the_first_account_unless_auth_sign_in_names_others(home_map, monkeypatch):
    home_map(FORM)
    roles = auth_config("shop").roles
    assert sign_in_roles("shop", roles) == ["manager"]
    monkeypatch.setenv("AQA_SIGN_IN", "shop:all")
    assert sign_in_roles("shop", roles) == roles


def test_a_refused_sign_in_pauses_the_account_until_env_holds_another_password(home_map, monkeypatch):
    home_map(FORM, SHOP_URL="https://shop.test", SHOP_MANAGER_LOGIN="m@shop.test", SHOP_MANAGER_PASSWORD="wrong-1")
    account = Account("shop", "manager")
    mark_refused(account, 'Role "manager" did not get signed in')
    with pytest.raises(RuntimeError, match="not tried again with the same login and password"):
        throw_if_paused(account)
    home_map(FORM, SHOP_URL="https://shop.test", SHOP_MANAGER_LOGIN="m@shop.test", SHOP_MANAGER_PASSWORD="fixed-2")
    throw_if_paused(account)  # another password: one new attempt


def test_the_sign_in_lock_is_released_after_work_and_a_dead_workers_lock_is_named(home_map):
    home_map(FORM, SHOP_URL="https://shop.test")
    account = Account("shop", "member")
    assert with_lock(account, "login", lambda: "signed in") == "signed in"
    assert not list(STATE_DIR.glob("shop.member.*.lock")), "The lock is gone after the work"
    left = STATE_DIR / "shop.member.shop.test.login.lock"
    left.write_text(json.dumps({"pid": 2_000_000_000, "test": "tests/ui/shop/a/b/b_ui_test.py › Cart"}), encoding="utf-8")
    assert release_left_locks() == ['state/shop.member.shop.test.login.lock — held by "tests/ui/shop/a/b/b_ui_test.py › Cart"']
    assert not left.exists()


def _jwt(exp: float, iat: float) -> str:
    def part(data: dict[str, float]) -> str:
        return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")

    return f"{part({'alg': 1})}.{part({'exp': exp, 'iat': iat})}.signature"


def test_a_token_is_reused_until_its_expiry_less_a_margin():
    now = time.time()
    assert seconds_left(_jwt(now + 3600, now)) == pytest.approx(3600 - 300, abs=2), "5 minutes off an hour's token"
    assert seconds_left(_jwt(now + 300, now)) == pytest.approx(300 - 60, abs=2), "a fifth of a 5-minute token's life"
    assert seconds_left("not-a-jwt") is None


def test_a_role_without_credentials_on_this_machine_is_skipped_with_the_names_to_fill_and_fails_on_ci(home_map, monkeypatch):
    from src.fixtures.auth import account_of
    from src.setup.auth.auth_config import missing_credentials

    home_map(FORM, SHOP_URL="https://shop.test", SHOP_MANAGER_LOGIN="m@shop.test", SHOP_AUDIT_LOGIN="a@shop.test")
    monkeypatch.delenv("SHOP_MANAGER_PASSWORD", raising=False)
    monkeypatch.delenv("SHOP_AUDITOR_PASSWORD", raising=False)
    assert missing_credentials(Account("shop", "manager")) == ["SHOP_MANAGER_PASSWORD"], "Addresses are the stand smoke's"
    assert missing_credentials(Account("shop", "auditor")) == ["SHOP_AUDITOR_PASSWORD"], "A further account's own login is read"
    with pytest.raises(pytest.skip.Exception, match=r'No credentials on this machine: Role "manager" needs SHOP_MANAGER_PASSWORD in \.env'):
        account_of("shop", "manager")
    monkeypatch.setenv("CI", "1")
    assert account_of("shop", "manager") == Account("shop", "manager"), "On CI the sign-in runs and fails with the names"
    monkeypatch.setenv("CI", "")
    monkeypatch.setenv("AQA_SIGN_IN", "shop:manager")
    assert account_of("shop", "manager") == Account("shop", "manager"), "auth:sign-in asked for it: it fails, never skipped"


def test_the_stand_is_alive_by_the_maps_lines_or_the_web_address_or_the_apis(home_map, monkeypatch):
    from src.setup.stand_alive import AliveCheck, alive_checks, alive_url, not_alive

    lines = '```app-wide\nplatform: shop\nalive: page /shop text "Our shop"\nalive: GET /health → 200\nalive: HEAD /ping\nalive: POST /x\n```'
    home_map(lines, SHOP_URL="https://shop.test/web", SHOP_API_URL="https://api.shop.test")
    page, health, ping, wrong = alive_checks("shop")
    assert (page.kind, page.path, page.text, page.line) == ("page", "/shop", "Our shop", "page /shop")
    assert (health.kind, health.method, health.status) == ("api", "GET", 200) and (ping.method, ping.status) == ("HEAD", None)
    assert wrong.error and wrong.error.startswith('Unknown line "alive: POST /x"'), "A wrong line fails only its own check"
    assert alive_url("shop", page) == "https://shop.test/web/shop", "The base's own path is kept"
    assert not_alive(health, "u", 200) is None and "expected 200" in (not_alive(health, "u", 503) or "")
    assert not_alive(ping, "u", 401) is None, "A 401 is alive: the sign-in is the account checks'"
    assert "the stand is down or deploying" in (not_alive(AliveCheck("page", "GET", "/", "page /"), "u", 502) or "")
    home_map("", SHOP_URL="https://shop.test")
    assert [check.line for check in alive_checks("shop")] == ["page /"], "No line: the web app opens"
    monkeypatch.delenv("SHOP_URL")
    home_map("", SHOP_API_URL="https://api.shop.test")
    assert [check.line for check in alive_checks("shop")] == ["GET /"], "No web address on this machine: the API's"
