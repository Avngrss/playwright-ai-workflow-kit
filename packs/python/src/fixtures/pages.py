"""The shared page layer — the `page` every app's test gets, and what the page hears. Part of the template, never edited
in a test home: an app's Page Objects are wired in src/fixtures/<app>/pages.py, its specs take `test` from
src/fixtures/<app>/test.py.

    page          the app's overlays closed whenever they appear (the map's ```app-wide), its toasts and background
                  errors recorded, a new tab watched; a failure says what the page showed and heard
    answer_to     does an action and checks the server's answer to it (src/assertions/shared/answers.py)
    answers_to    the same for an action awaiting several answers
    answer_to_on  answer_to on another browser's page — a second role of an E2E journey
    page_as       a page signed in as another role of the app (`manager = page_as("manager")`), closed after the test
    sign_in       signing in as a step of the test itself — a sign-in or sign-out case, with @use(session="signed-out")
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from typing import Any
from urllib.parse import urlsplit

import pytest
from playwright.sync_api import Browser, Page, Playwright, Response

from src.assertions.shared.answers import AnswersTo, AnswerTo
from src.fixtures.api import BEFORE_UNDOS
from src.fixtures.auth import account_of
from src.fixtures.base import prepared
from src.reporting.notes import REPORTS, attach, attach_png, failed, first_note, note
from src.reporting.product_change import error_context
from src.reporting.readable_error import mask_secrets
from src.reporting.steps import step
from src.setup.app_messages import record_app_messages
from src.setup.app_wide import install_app_wide_handlers, test_id_of
from src.setup.auth.auth_config import Account, auth_config, who
from src.setup.auth.browser_session import browser_session, sign_in_here
from src.setup.auth.form_login import login_form_shown
from src.setup.platforms import missing_url
from src.setup.request_capture import SLOW_ANSWER_MS, folded_path

SESSION_ENDED = (
    "The shared session ended during the run — this test was sent to the sign-in page. A test that signs out, changes "
    'the password or ends sessions needs a session of its own: @use(session="own").'
)


def _slow_answers_of(page: Page, found: list[str], times: dict[str, list[int]]) -> None:
    """The server's answers later than SLOW_ANSWER_MS: listed under the run summary ("Slow answers"), so a test that
    waited them out (request_capture's answer limit) does not hide a slow stand. Every answer's time too, by request with
    its ids folded: the run summary's answerTimes, kept per machine by core (scripts/report/answer-times.mjs)."""

    def finished(request: Any) -> None:
        if request.resource_type not in ("xhr", "fetch"):
            return
        took = (request.timing or {}).get("responseEnd", -1)
        if took > SLOW_ANSWER_MS:
            found.append(f"{request.method} {urlsplit(request.url).path} — {took / 1000:.1f} s")
        where = f"{request.method} {folded_path(urlsplit(request.url).path)}"
        if took >= 0 and len(times.setdefault(where, [])) < 50:
            times[where].append(int(took))

    page.on("requestfinished", finished)


def _background_of(page: Page, found: list[str]) -> None:
    """Server errors (5xx), page errors and console errors while the test runs — a failure quotes them."""

    def answered(response: Response) -> None:
        if response.status < 500:
            return
        where = f"{response.request.method} {urlsplit(response.url).path}"
        # An answer the test itself fulfilled (a mocked server error) comes from no server: it is listed, never read
        # as the stand's error — else a mocked case could never be proven red at its own line.
        try:
            mocked = not response.from_service_worker and response.server_addr() is None
        except Exception:  # noqa: BLE001
            mocked = False
        found.append(f"Mocked {response.status} (the test's own route): {where}" if mocked else f"Server {response.status}: {where}")

    def console(message: Any) -> None:
        # A failed resource load is already a response (5xx above) or noise (a missing favicon).
        if message.type == "error" and not message.text.startswith("Failed to load resource"):
            found.append(f"Console error: {message.text.splitlines()[0] if message.text else ''}")

    page.on("response", answered)
    page.on("pageerror", lambda error: found.append(f"Page error: {str(error).splitlines()[0] if str(error) else error!r}"))
    page.on("console", console)


def _known_bug_screens(page: Page, node: Any) -> Callable[[], None]:
    """A known bug failing at its step reads as skipped (the plugin), so the browser's own failure screenshot never
    fires: the screens at the bug are kept — the evidence for its ticket, run after run. Every open page of the test's
    browser (the bug may be on another role's page), once: before the first undo, which may close that role's browser,
    or when this page ends, whichever comes first."""
    taken = False

    def keep() -> None:
        nonlocal taken
        bug = first_note(node, "known-bug")
        call = node.stash.get(REPORTS, {}).get("call")
        if taken or not bug or bug.get("came_back") or call is None or not call.skipped:
            return
        taken = True
        browser = page.context.browser
        contexts = browser.contexts if browser else [page.context]
        shown = [each for context in contexts for each in context.pages if not each.is_closed() and each.url != "about:blank"]
        for n, each in enumerate(shown, 1):
            try:
                screen = each.screenshot()
            except Exception:  # noqa: BLE001 — a page gone keeps no screen
                continue
            attach_png(f"Known bug — the screen {n}", screen)
            attach(f"Known bug — the page {n}", mask_secrets(each.url))

    return keep


@pytest.fixture
def page(page: Page, browser_context_args: dict[str, Any], platform: str, session: str, role: str, request: pytest.FixtureRequest) -> Iterator[Page]:
    # The app's address, as the project gives it to the browser (src/fixtures/base.py).
    if not browser_context_args.get("base_url"):
        raise RuntimeError(missing_url(platform, "ui"))
    install_app_wide_handlers(page, platform)
    messages = record_app_messages(page.context)
    background: list[str] = []
    _background_of(page, background)
    slow_answers: list[str] = []
    answer_times: dict[str, list[int]] = {}
    _slow_answers_of(page, slow_answers, answer_times)
    # A link with target="_blank" opens a tab of its own: it gets the app's overlay handling too, and when the test
    # fails while looking at the first tab, the failure names the new one (else it reads only as a timeout).
    tabs: list[Page] = []

    def opened(tab: Page) -> None:
        tabs.append(tab)
        try:
            install_app_wide_handlers(tab, platform)
        except Exception:  # noqa: BLE001
            pass

    page.context.on("page", opened)
    keep_screens = _known_bug_screens(page, request.node)
    request.node.stash[BEFORE_UNDOS] = keep_screens
    yield page
    keep_screens()
    # pytest's Stash has no pop: the key is deleted when it is there (the data fixture's undos may have run it already).
    if BEFORE_UNDOS in request.node.stash:
        del request.node.stash[BEFORE_UNDOS]
    found = mask_secrets("\n".join(list(dict.fromkeys(background))[:20]))
    if found:
        attach("Background errors", found)
        note(request.node, "background-errors", found)
    if answer_times:
        note(request.node, "answer-times", json.dumps(answer_times))
    if slow_answers:
        slow = "\n".join(slow_answers[:20])
        attach("Slow answers", slow)
        note(request.node, "slow-answers", slow)
    if not failed(request.node):
        return
    # A page still blank (the test failed before opening one) names nothing a person could open.
    if page.url != "about:blank":
        note(request.node, "page-at-failure", page.url)
        # The page as it was at the failure — Playwright's error context: the report's failure reads a reworded text
        # against it (src/reporting/product_change.py).
        try:
            context = error_context(page.locator("body").aria_snapshot(timeout=2000))
        except Exception:  # noqa: BLE001 — a page closed or gone names nothing to read
            context = None
        if context:
            attach("error-context", mask_secrets(context))
            note(request.node, "error-context", context)
    said = mask_secrets("\n".join(f'"{text}"' for text in messages[-5:]))
    if said:
        attach("Messages the app showed", said)
        note(request.node, "app-messages", said)
    others = mask_secrets("\n".join(tab.url for tab in tabs))
    if others:
        body = (
            f"A new tab opened during the test: {', '.join(others.splitlines())} — the test kept working on its first tab. A link with "
            'target="_blank" is followed with page.expect_popup() (or its address is opened when the move itself is not what the test checks).'
        )
        attach("New tab", body)
        note(request.node, "new-tab", body)
    # Sent to the sign-in page with the shared session: another test ended it (signed out of it, changed the password)
    # — the failure says so instead of reading as a missing element.
    try:
        ended = session == "shared" and role != "none" and auth_config(platform).configured and login_form_shown(page, platform)
    except Exception:  # noqa: BLE001
        ended = False
    if ended:
        attach("Session ended", SESSION_ENDED)
        note(request.node, "session-ended", SESSION_ENDED)


@pytest.fixture
def answer_to(page: Page) -> AnswerTo:
    return AnswerTo(page)


@pytest.fixture
def answers_to(page: Page) -> AnswersTo:
    return AnswersTo(page)


@pytest.fixture
def answer_to_on() -> Callable[[Page], AnswerTo]:
    """`manager_answer_to = answer_to_on(manager_page)` — answer_to, bound to the test's own page, never hears another
    browser's (agents/rules/specs.md §E2E specs and several roles)."""
    return AnswerTo


@pytest.fixture
def page_as(
    browser: Browser, playwright: Playwright, platform: str, browser_context_args: dict[str, Any], aqa_project: str | None
) -> Iterator[Callable[[str], Page]]:
    """A page in a browser context of its own, signed in as another role of the test's app (its shared session), with
    the app's time zone, language, test id and overlays — the second role of an E2E journey."""
    opened = []

    def open_as(role: str) -> Page:
        # A role this machine's .env has no credentials for skips the test, as the test's own role does (auth.py).
        account = account_of(platform, role)
        playwright.selectors.set_test_id_attribute(test_id_of(platform))
        context = prepared(browser.new_context(**{**browser_context_args, "storage_state": browser_session(browser, account)}), aqa_project)
        opened.append(context)
        other = context.new_page()
        install_app_wide_handlers(other, platform)
        return other

    yield open_as
    for context in opened:
        try:
            context.close()
        except Exception:  # noqa: BLE001
            pass


@pytest.fixture
def sign_in(page: Page, role: str, platform: str) -> Callable[..., None]:
    """`sign_in()` / `sign_in("manager")`: the map's form steps on this test's page, as the role (default: the test's
    own) from .env. The values typed are taken out of the trace and every attachment (src/reporting/secret_scrub.py)."""

    def as_role(as_: str | None = None) -> None:
        account = Account(platform, as_ or (role if role and role != "none" else auth_config(platform).default_role))
        with step(f"Sign in as {who(account).lower()} through the sign-in form"):
            sign_in_here(page, account)

    return as_role
