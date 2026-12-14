"""What an app does on its own, whatever the test: overlays that pop up over any page (a promotion pop-up, a cookie
banner, "what's new", "session expired"), the sign that a page has finished loading, the attribute it marks its
elements for tests with, and the time zone and language its pages show dates and numbers in. Written once in
specs/project-map.md (the ```app-wide block, one per app with `platform: <app>`) by the kit's skills when they meet
them; installed for every page by src/fixtures/pages.py — specs and Page Objects never handle them.

    dismiss: dialog "<text in the dialog>" by "<button>"   a modal dialog (matched inside role=dialog)
    dismiss: "<text the overlay shows>" by "<button>"      a banner or panel that is not a dialog
    ready when: hidden "<text>"                            e.g. hidden "Loading…"
    ready when: hidden role <role>                         e.g. hidden role progressbar
    test id: <attribute>                                   e.g. test id: data-test (none: data-testid)
    timezone: <IANA zone>                                  e.g. timezone: Europe/Berlin (none: UTC)
    locale: <BCP 47 tag>                                   e.g. locale: de-DE (none: en-US)
    product source: <repo> [<folder>] [<ref>]              e.g. product source: ../web-shop src (one per repo; product_sources_of)
    alive: page <path> [text "<text>"] · GET <path> [→ <status>]   what "the stand is alive" means (src/setup/stand_alive.py)
"""

from __future__ import annotations

import re
import weakref
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from src.setup.map_block import ROOT, read_map_block
from src.setup.platforms import default_platform

if TYPE_CHECKING:
    from playwright.sync_api import Page

LINES = 'use: dismiss: [dialog] "<text>" by "<button>" · ready when: hidden "<text>" · ready when: hidden role <role>'
READY_TIMEOUT_MS = 15_000


@dataclass(frozen=True)
class Dismiss:
    dialog: bool
    text: str
    button: str


@dataclass
class AppWide:
    dismiss: list[Dismiss] = field(default_factory=list)
    # ("text", "Loading…") or ("role", "progressbar")
    ready: list[tuple[str, str]] = field(default_factory=list)


def _read(platform: str) -> AppWide:
    block = read_map_block("app-wide", platform) or {}
    found = AppWide()
    for line in block.get("dismiss", []):
        match = re.fullmatch(r'(dialog )?"([^"]+)" by "([^"]+)"', line)
        if not match:
            raise ValueError(f'Unknown line "dismiss: {line}" in specs/project-map.md (app-wide) — {LINES}')
        found.dismiss.append(Dismiss(bool(match.group(1)), match.group(2), match.group(3)))
    for line in block.get("ready when", []):
        text = re.fullmatch(r'hidden "([^"]+)"', line)
        role = re.fullmatch(r"hidden role (\S+)", line)
        if text:
            found.ready.append(("text", text.group(1)))
        elif role:
            found.ready.append(("role", role.group(1)))
        else:
            raise ValueError(f'Unknown line "ready when: {line}" in specs/project-map.md (app-wide) — {LINES}')
    return found


def test_id_of(platform: str) -> str:
    """The attribute `get_by_test_id` reads for this app: the block's `test id:` line, else Playwright's data-testid."""
    attribute = (read_map_block("app-wide", platform) or {}).get("test id", [None])[0]
    if attribute is None:
        return "data-testid"
    if not re.fullmatch(r"[a-z][a-z0-9-]*", attribute):
        raise ValueError(f'Unknown line "test id: {attribute}" in specs/project-map.md (app-wide) — use: test id: <attribute>, e.g. test id: data-test')
    return attribute


test_id_of.__test__ = False  # type: ignore[attr-defined] — a support function, not a test pytest should collect


def zone_and_locale_of(platform: str) -> tuple[str, str]:
    """The time zone and language the app's browser runs in — the block's `timezone:` and `locale:` lines; without them
    UTC and en-US, as on CI — a date or a number on screen never follows the machine running the tests."""
    block = read_map_block("app-wide", platform) or {}
    zone = block.get("timezone", ["UTC"])[0]
    locale = block.get("locale", ["en-US"])[0]
    try:
        ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError(f'Unknown line "timezone: {zone}" in specs/project-map.md (app-wide) — use: timezone: <IANA zone>, e.g. timezone: Europe/Berlin') from None
    if not re.fullmatch(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*", locale):
        raise ValueError(f'Unknown line "locale: {locale}" in specs/project-map.md (app-wide) — use: locale: <BCP 47 tag>, e.g. locale: de-DE')
    return zone, locale


@dataclass(frozen=True)
class ProductSource:
    name: str
    repo: str
    folder: str | None
    ref: str


def product_sources_of(platform: str) -> list[ProductSource]:
    """The block's `product source: <repo> [<folder>] [<ref>]` lines — where the app's own source is (its web app first,
    then its API and services), the repo from the test home, `.` the whole repo, the ref its default branch without
    one. Core reads the same lines (scripts/agent/product-since.mjs)."""
    found: list[ProductSource] = []
    for line in (read_map_block("app-wide", platform) or {}).get("product source", []):
        parts = line.split()
        folder = parts[1] if len(parts) > 1 else None
        ref = parts[2] if len(parts) > 2 else None
        at = (ROOT / parts[0]).resolve()
        found.append(ProductSource(at.name, str(at), None if folder in (None, ".") else folder, ref or "origin/HEAD"))
    return found


_cache: dict[str, AppWide] = {}  # memo: each app's ```app-wide block
_page_app: weakref.WeakKeyDictionary[Any, str] = weakref.WeakKeyDictionary()  # memo: which app each open page belongs to


def app_wide(platform: str) -> AppWide:
    if platform not in _cache:
        _cache[platform] = _read(platform)
    return _cache[platform]


def install_app_wide_handlers(page: Page, platform: str) -> None:
    """Closes each known overlay of the page's app whenever it shows up while an action or a web-first check waits —
    Playwright's locator handlers, installed once per page — then the action is retried."""
    _page_app[page] = platform
    for each in app_wide(platform).dismiss:
        overlay = page.get_by_role("dialog").filter(has_text=each.text) if each.dialog else page.get_by_text(each.text).first
        close = overlay.get_by_role("button", name=each.button, exact=True) if each.dialog else page.get_by_role("button", name=each.button, exact=True).first
        page.add_locator_handler(overlay, lambda _overlay=None, close=close: close.click())


def app_ready(page: Page) -> None:
    """The page has finished loading by its app's own sign (its spinner gone) — called by Page Objects after navigating."""
    from playwright.sync_api import expect

    for kind, value in app_wide(_page_app.get(page) or default_platform()).ready:
        loading = page.get_by_role(value) if kind == "role" else page.get_by_text(value, exact=True)  # type: ignore[arg-type]
        name = f"role {value}" if kind == "role" else f'"{value}"'
        expect(loading.filter(visible=True), f"The page finished loading ({name} gone)").to_have_count(0, timeout=READY_TIMEOUT_MS)
