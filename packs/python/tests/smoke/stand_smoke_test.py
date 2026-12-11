"""Part of the template, never edited — "is the stand alive?" for every app of the map, first in every run: each app's
```app-wide `alive:` lines (src/setup/stand_alive.py), checked with no account. Every other test of the app waits for
it (its `smoke:<app>` project): a dead stand stops the run with one cause. The account checks are
sign_in_smoke_test.py (`sign-in:<app>`), which nothing waits for.

    the app's pages        each `alive: page <path>` (none: `page /`) opens — no 5xx, no network error — and shows
                           something, or the line's `text "<text>"`
    the app's API          each `alive: GET <path>` answers with no credentials — no 5xx, or the line's `→ <status>`
"""

from collections.abc import Callable

import pytest
from playwright.sync_api import Page, Playwright

from src.fixtures.test import expect, step, test, use
from src.setup.app_wide import app_ready
from src.setup.platforms import is_registered
from src.setup.stand_alive import alive_checks, alive_url, not_alive, unreachable

SETTLE_MS = 25_000
NOT_REGISTERED = "No app in specs/project-map.md §Apps and services yet — the setup skill (/setup) adds it"


def _has(kind: str) -> Callable[[str], bool]:
    return lambda app: any(check.kind == kind for check in alive_checks(app))


@pytest.mark.aqa_apps.with_args(_has("page"))
@use(role="none")
@test("The stand answers: its pages open", tag="@smoke")
def test_stand_pages_open(platform: str, page: Page) -> None:
    if not is_registered():
        pytest.skip(NOT_REGISTERED)
    for check in (each for each in alive_checks(platform) if each.kind == "page"):
        if check.error:
            pytest.fail(check.error, pytrace=False)
        url = alive_url(platform, check)
        with step(f"Open {check.path}"):
            try:
                answer = page.goto(url)
            except Exception as error:  # noqa: BLE001 — any failure to reach the stand reads as the stand's
                pytest.fail(unreachable(url, error), pytrace=False)
        with step("Verify the stand answered"):
            # Failed in the stand's own words ("answered 503", "Could not reach"): the run's summary reads them as the stand's.
            why = not_alive(check, url, answer.status) if answer else None
            if why:
                pytest.fail(why, pytrace=False)
        with step(f'Verify the page shows "{check.text}"' if check.text else "Verify the page shows something, not a blank one"):
            # The app's own "loaded" sign first (the map's app-wide `ready when:`), then what it shows — a blank page is a dead stand too.
            app_ready(page)
            shown = page.get_by_text(check.text).first if check.text else page.locator("body :visible").first
            expect(shown, f'The page shows "{check.text}"' if check.text else "The page shows something, not a blank one").to_be_visible(timeout=SETTLE_MS)


@pytest.mark.aqa_apps.with_args(_has("api"))
@use(role="none")
@test("The stand answers: its API answers with no credentials", tag="@smoke")
def test_stand_api_answers(platform: str, playwright: Playwright, request: pytest.FixtureRequest) -> None:
    if not is_registered():
        pytest.skip(NOT_REGISTERED)
    api = playwright.request.new_context(ignore_https_errors=True)
    request.addfinalizer(api.dispose)
    for check in (each for each in alive_checks(platform) if each.kind == "api"):
        url = alive_url(platform, check)
        with step(f"Send {check.method} {check.path} with no credentials"):
            try:
                status = api.fetch(url, method=check.method, fail_on_status_code=False, max_redirects=0).status
            except Exception as error:  # noqa: BLE001 — any failure to reach the stand reads as the stand's
                pytest.fail(unreachable(url, error), pytrace=False)
        with step("Verify the stand answered"):
            why = not_alive(check, url, status)
            if why:
                pytest.fail(why, pytrace=False)
