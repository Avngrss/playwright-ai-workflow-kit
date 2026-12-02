"""Part of the template, never edited — "is the stand alive?" for every app of the map, first in every run. Roles,
sign-in and "who am I" come from each app's ```auth block.

Each check runs once per app (its `smoke:<app>` project) and is declared only for the apps whose block has it
(`aqa_apps`), decided before a browser or a request starts — an app without a web UI never needs its address:

    a public web app (its block signs in nowhere)   opens at its address
    the first account (or `npm run auth:sign-in -- <app> <role|all>`: those roles, a step each)
        web sign-in                                 is signed in to the web app, not sent to its sign-in page
        API sign-in                                 its session is accepted by the API's "who am I" (`session check:`),
                                                    or — no such request known yet — at least gets credentials
    a web sign-in                                   a signed-out visitor is sent to the sign-in page
"""

from collections.abc import Callable

import pytest
from playwright.sync_api import Page, Playwright

from src.assertions.shared.http import answer_of
from src.assertions.shared.sign_in import expect_app_opened, sees_sign_in_form, session_check_url, signed_in
from src.fixtures.test import poll, step, test, use
from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import SINGLE_ACCOUNT, Account, auth_config, resolve, sign_in_roles
from src.setup.platforms import platform_of

SETTLE_S = 25
NOT_SET_UP = "Login is not set up yet — the setup skill (/setup) sets it up"


def _public_web_app(app: str) -> bool:
    config = auth_config(app)
    return config.configured and platform_of(app).ui is not None and not config.roles


def _web_sign_in(app: str) -> bool:
    config = auth_config(app)
    return config.configured and bool(config.roles) and config.ui.mode != "none"


def _api_session_check(app: str) -> bool:
    config = auth_config(app)
    return config.configured and bool(config.roles) and config.api.mode != "none" and bool(config.session_check)


def _api_credentials(app: str) -> bool:
    config = auth_config(app)
    return config.configured and bool(config.roles) and config.api.mode != "none" and not config.session_check


def _signs_in_on_the_web(app: str) -> bool:
    config = auth_config(app)
    return not (config.configured and config.ui.mode == "none")


def _roles(platform: str) -> list[tuple[str, str]]:
    """The accounts checked — (role, how a step names it): the first only, unless auth:sign-in asks for others."""
    roles = auth_config(platform).roles
    single = roles == [SINGLE_ACCOUNT]
    return [(role, "the user" if single else f"the {role}") for role in sign_in_roles(platform, roles)]


def _guarded_page(platform: str) -> str:
    """An app open to visitors is checked on its members-only page: a visitor is sent to sign in, a user stays."""
    members_only = auth_config(platform).ui.members_only
    return resolve(members_only) if members_only else "./"


@pytest.mark.aqa_apps.with_args(_public_web_app)
@use(role="none")
@test("The web app opens", tag="@smoke")
def test_web_app_opens(page: Page) -> None:
    with step("Open the web app"):
        opened = page.goto("./")
    with step("Verify the app shows its page"):
        expect_app_opened(page, opened)


@pytest.mark.aqa_apps.with_args(_web_sign_in)
@test("The user is signed in to the web app", tag="@smoke")
def test_signed_in_to_the_web_app(platform: str, page_as: Callable[[str], Page]) -> None:
    for role, user in _roles(platform):
        with step(f"Open the web app as {user}"):
            signed = page_as(role)
            signed.goto(_guarded_page(platform))
        with step(f"Verify the app opens for {user}, not its sign-in page"):
            poll(lambda signed=signed: signed_in(signed, platform), "The user stays in the app, not on a sign-in page", timeout_s=SETTLE_S).to_be(True)


@pytest.mark.aqa_apps.with_args(_api_session_check)
@test("The user's session is accepted for data requests", tag="@smoke")
def test_session_accepted_for_data_requests(platform: str, playwright: Playwright, request: pytest.FixtureRequest) -> None:
    api = playwright.request.new_context(ignore_https_errors=True)
    try:
        for role, user in _roles(platform):
            with step(f"Ask the server who is signed in as {user}"):
                headers = api_headers(lambda: request.getfixturevalue("browser"), Account(platform, role))
                answer = answer_of(api.get(session_check_url(platform), headers=headers))
                assert answer.status == 200, answer.says
    finally:
        api.dispose()


@pytest.mark.aqa_apps.with_args(_api_credentials)
@test("The user gets credentials for data requests", tag="@smoke")
def test_gets_credentials_for_data_requests(platform: str, request: pytest.FixtureRequest) -> None:
    for role, user in _roles(platform):
        with step(f"Get sign-in credentials as {user}"):
            headers = api_headers(lambda: request.getfixturevalue("browser"), Account(platform, role))
            assert len(headers) > 0, "Sign-in credentials"


@pytest.mark.aqa_apps.with_args(_signs_in_on_the_web)
@use(role="none")
@test("A signed-out visitor is sent to the sign-in page", tag="@smoke")
def test_signed_out_visitor(platform: str, request: pytest.FixtureRequest) -> None:
    if not auth_config(platform).configured:
        pytest.skip(NOT_SET_UP)
    page: Page = request.getfixturevalue("page")
    with step("Open the web app without signing in"):
        page.goto(_guarded_page(platform))
    with step("Verify the sign-in page is shown instead of the app"):
        poll(lambda: sees_sign_in_form(page, platform), "A signed-out visitor sees the sign-in form", timeout_s=SETTLE_S).to_be(True)
