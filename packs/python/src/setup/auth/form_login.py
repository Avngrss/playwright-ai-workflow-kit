"""The map's sign-in form steps (specs/project-map.md §Auth) — the steps a person takes, read from the map. Nothing
product-specific: any app with a form fits."""

from __future__ import annotations

import re
import time
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit

from src.setup.auth.auth_config import Account, FormStep, auth_config, resolve, resolve_all, who

if TYPE_CHECKING:
    from playwright.sync_api import Browser, Locator, Page

# One login step waits this long for its field or button — a wrong label fails fast with what the page shows.
STEP_TIMEOUT_MS = 15_000
SIGNED_IN_TIMEOUT_S = 20
StorageState = dict[str, Any]
PASSWORD_FIELD = "input[type=password]:visible"


def _field(page: Page, target: str) -> Locator:
    """A field by what a person reads next to it: its label, placeholder or accessible name."""
    if target == "password":
        return page.locator(PASSWORD_FIELD).first
    return page.get_by_label(target, exact=True).or_(page.get_by_placeholder(target, exact=True)).or_(page.get_by_role("textbox", name=target, exact=True)).first


def _run_step(page: Page, step: FormStep, credentials: dict[str, str]) -> None:
    if step.action == "click":
        page.get_by_role("button", name=step.target, exact=True).click(timeout=STEP_TIMEOUT_MS)
    elif step.action == "wait":
        page.get_by_text(step.target, exact=True).first.wait_for(timeout=STEP_TIMEOUT_MS)
    else:
        _field(page, step.target).fill(credentials[step.value or "login"], timeout=STEP_TIMEOUT_MS)


def login_form_shown(page: Page, platform: str) -> bool:
    """The sign-in form is on the page: every field and button of its first screen (the map's steps up to the first
    click) is visible — so a profile page with an "Email" field never counts as one. Without form steps (a custom
    login), a visible password field is the sign."""
    steps = auth_config(platform).ui.steps
    clicks = [index for index, step in enumerate(steps) if step.action == "click"]
    first_screen = [step for step in steps[: clicks[0] + 1 if clicks else len(steps)] if step.action != "wait"]
    if not first_screen:
        return page.locator(PASSWORD_FIELD).first.is_visible()
    for step in first_screen:
        target = page.get_by_role("button", name=step.target, exact=True).first if step.action == "click" else _field(page, step.target)
        if not target.is_visible():
            return False
    return True


def _texts_of(found: Locator) -> list[str]:
    try:
        texts = found.evaluate_all("nodes => nodes.map((node) => node.innerText.trim()).filter(Boolean)")
    except Exception:  # noqa: BLE001 — a page closing or navigating shows nothing
        return []
    return [str(text) for text in texts]


def what_the_page_asks(page: Page) -> str:
    """What the page shows after a refused login — headings, field labels, alerts; never a field's value — so "wrong
    password" and "now asks for a code" read differently. The buttons tell which step label to fix in the map."""
    alerts = page.locator("[role=alert], [aria-live], [class*=error i], [class*=alert i], [class*=invalid i]")
    texts = [*_texts_of(alerts), *_texts_of(page.locator("h1, h2, h3, label"))]
    shown = [re.sub(r"\s+", " ", text)[:80] for text in list(dict.fromkeys(texts))[:5]]
    buttons = list(dict.fromkeys(_texts_of(page.get_by_role("button"))[:6]))
    said = ' showing "' + '" · "'.join(shown) + '"' if shown else ""
    return said + (', buttons "' + '" · "'.join(buttons) + '"' if buttons else "")


def form_login(browser: Browser, account: Account) -> StorageState:
    """Logs the account in through its app's own login form and returns the browser session."""
    context = browser.new_context(ignore_https_errors=True, storage_state={"cookies": [], "origins": []})
    try:
        page = context.new_page()
        sign_in_on_page(page, account)
        return dict(context.storage_state())
    finally:
        try:
            context.close()
        except Exception:  # noqa: BLE001 — closing a context that is gone already
            pass


def _where(page: Page) -> str:
    at = urlsplit(page.url)
    return f"{at.scheme}://{at.netloc}{at.path}"


def sign_in_on_page(page: Page, account: Account) -> None:
    """The map's sign-in steps on a given page — the same steps every session is made with: opens the app's start, fills
    and clicks as the map says, and waits until the app (not its sign-in page) shows."""
    ui = auth_config(account.platform).ui
    login, password = resolve_all([ui.login, ui.password], account)
    page.goto(resolve(ui.start))
    for step in ui.steps:
        try:
            _run_step(page, step, {"login": login, "password": password})
        except Exception:  # noqa: BLE001 — a step the page does not offer is a map to fix, never a refused login
            raise RuntimeError(
                f'Login step {step.action} "{step.target}" found nothing to {step.action} on {urlsplit(page.url).path}{what_the_page_asks(page)} — fix that step in specs/project-map.md §Auth'
            ) from None
    wanted = resolve(ui.signed_in_url) if ui.signed_in_url else None
    deadline = time.monotonic() + SIGNED_IN_TIMEOUT_S
    landed = left = False
    while True:
        # A login page on the app's own host also "starts with" its URL — signed in only once the password field is gone.
        landed = landed or (page.url.startswith(wanted) if wanted else page.get_by_text(ui.signed_in_text or "", exact=True).first.is_visible())
        left = not page.locator(PASSWORD_FIELD).first.is_visible()
        if (landed and left) or time.monotonic() > deadline:
            break
        page.wait_for_timeout(250)
    if not (landed and left):
        if left:
            sign = f"url starts with {ui.signed_in_url}" if ui.signed_in_url else f'text "{ui.signed_in_text}"'
            raise RuntimeError(
                f'{who(account)} left the sign-in form, but the page {_where(page)} does not match "signed in when: {sign}"{what_the_page_asks(page)} — '
                "fix that line in specs/project-map.md §Auth; a page asking for a one-time code, a captcha or SSO needs a decision from the team"
            )
        raise RuntimeError(
            f"{who(account)} did not get signed in — after the login steps the page is {_where(page)}{what_the_page_asks(page)}. "
            "Check its login and password in .env; if the app now asks for a one-time code, a captcha or SSO, the login needs a decision from the team"
        )
    # The app stores its session as its requests settle; one with a live stream or polling never goes quiet — at most 5 s.
    try:
        page.wait_for_load_state("networkidle", timeout=5_000)
    except Exception:  # noqa: BLE001
        pass
