"""Part of the template, never edited — "is the stand alive?" for every app of the map, first in every run.

Each check runs once per app (its `smoke:<app>` project) and is declared only for the apps whose ```auth block has
it (`aqa_apps`): a public web app — its block signs in nowhere — is checked by opening at its address. Signing in as
a role and the signed-out redirect come with the Python pack's sign-in fixtures (the kit's next part).
"""

import pytest
from playwright.sync_api import Page

from src.assertions.shared.sign_in import expect_app_opened
from src.fixtures.test import step, test
from src.setup.auth.auth_config import auth_config
from src.setup.platforms import platform_of


def _public_web_app(app: str) -> bool:
    config = auth_config(app)
    return config.configured and platform_of(app).ui is not None and not config.roles


def _signs_in_on_the_web(app: str) -> bool:
    config = auth_config(app)
    return not (config.configured and config.ui_mode == "none")


@pytest.mark.aqa_apps.with_args(_public_web_app)
@test("The web app opens", tag="@smoke")
def test_web_app_opens(page: Page) -> None:
    with step("Open the web app"):
        opened = page.goto("./")
    with step("Verify the app shows its page"):
        expect_app_opened(page, opened)


@pytest.mark.aqa_apps.with_args(_signs_in_on_the_web)
@test("A signed-out visitor is sent to the sign-in page", tag="@smoke")
def test_signed_out_visitor(platform: str) -> None:
    if not auth_config(platform).configured:
        pytest.skip("Login is not set up yet — the setup skill (/setup) sets it up")
    pytest.skip("the Python pack signs in with its sign-in fixtures — the kit's next part")
