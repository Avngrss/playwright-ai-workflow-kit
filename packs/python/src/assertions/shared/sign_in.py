"""The sign-in smoke's checks."""

from __future__ import annotations

from playwright.sync_api import Page, Response

from src.fixtures.test import expect
from src.setup.app_wide import app_ready


def expect_app_opened(page: Page, response: Response | None) -> None:
    """The app's address answers and the app shows a page, not a blank one."""
    status = response.status if response else None
    assert response is None or response.ok, f"The app's address answers (status {status})"
    app_ready(page)
    expect(page.locator("body :visible").first, "The app shows its page, not a blank one").to_be_visible()
