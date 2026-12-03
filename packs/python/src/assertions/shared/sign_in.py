"""The sign-in checks — the sign-in smoke's and a sign-in or sign-out case's (`@use(session="signed-out")`)."""

from __future__ import annotations

from typing import TYPE_CHECKING
from urllib.parse import urlsplit

from src.setup.app_wide import app_ready
from src.setup.auth.auth_config import auth_config, resolve
from src.setup.auth.form_login import login_form_shown

if TYPE_CHECKING:
    from playwright.sync_api import Page, Response


def expect_app_opened(page: Page, response: Response | None) -> None:
    """A public app (its ```auth block signs in nowhere) opened: its address answered, the page finished loading by the
    app's own sign (the map's ```app-wide `ready when:`) and shows something — a blank page means a dead stand too."""
    from playwright.sync_api import expect

    status = response.status if response else None
    assert response is None or response.ok, f"The app's address answers (status {status})"
    app_ready(page)
    expect(page.locator("body :visible").first, "The app shows its page, not a blank one").to_be_visible()


def _settled(page: Page) -> None:
    """The page settles: its requests go quiet — an app with a live stream or polling never does, so at most 5 s; the
    poll around the reader reads it again on a slow stand."""
    try:
        page.wait_for_load_state("networkidle", timeout=5_000)
    except Exception:  # noqa: BLE001
        pass


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def signed_in(page: Page, platform: str) -> bool:
    """Is the user signed in now — the page settled on the app's own address and the sign-in form not shown — for the
    step's own check: `poll(lambda: signed_in(page, platform), "The user stays in the app, not on a sign-in page").to_be(True)`."""
    _settled(page)
    on_app = _origin(page.url) == _origin(resolve(auth_config(platform).ui.start))
    return on_app and not login_form_shown(page, platform)


def sees_sign_in_form(page: Page, platform: str) -> bool:
    """Does the visitor see the sign-in form — on the app's host or the identity provider's:
    `poll(lambda: sees_sign_in_form(page, platform), "A signed-out visitor sees the sign-in form").to_be(True)`."""
    _settled(page)
    return login_form_shown(page, platform)


def session_check_url(platform: str) -> str:
    """The app's "session check" — a cheap "who am I" request its API answers 200 to a signed-in user."""
    check = auth_config(platform).session_check
    if not check:
        raise RuntimeError("specs/project-map.md §Auth has no \"session check:\" line — the auth setup step adds the API's \"who am I\" request there")
    return resolve(check)
