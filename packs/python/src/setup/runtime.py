"""The one Playwright of this process. Inside a run it is pytest-playwright's own (src/fixtures/base.py binds it for the
session); a script of its own (`npm run data:sweep`, `npm run stand:find`, the sweep before and after a run) starts one
for as long as it needs it. Python's sync Playwright runs one at a time per thread, so support code never starts a
second one beside the run's:

    with playwright() as pw:
        context = pw.request.new_context(base_url=…)
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from playwright.sync_api import Browser, Playwright

_bound: list[Playwright] = []  # memo: the Playwright this process runs now — the run's, or a script's own


def bind(handle: Playwright) -> None:
    """The run's Playwright (pytest-playwright's `playwright` fixture), for as long as the session lasts."""
    _bound.append(handle)


def unbind(handle: Playwright) -> None:
    if handle in _bound:
        _bound.remove(handle)


@contextmanager
def playwright() -> Iterator[Playwright]:
    """The Playwright running now, or one started for this block."""
    if _bound:
        yield _bound[-1]
        return
    from playwright.sync_api import sync_playwright

    with sync_playwright() as started:
        _bound.append(started)
        try:
            yield started
        finally:
            unbind(started)


BrowserOnDemand = Callable[[], "Browser"]


class LaunchOnDemand:
    """A Chromium started only when a sign-in needs one (a token, a key or a refresh token never does); `close()` after."""

    def __init__(self, handle: Playwright) -> None:
        self.handle = handle
        self.browser: Browser | None = None

    def __call__(self) -> Browser:
        if self.browser is None:
            self.browser = self.handle.chromium.launch()
        return self.browser

    def close(self) -> None:
        if self.browser is not None:
            try:
                self.browser.close()
            finally:
                self.browser = None
