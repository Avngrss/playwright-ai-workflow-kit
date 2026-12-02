"""A message the app announces after an action — a toast, a snackbar or an alert (role "alert" or "status"), found by
its text. Checked right after the action, as the next line: a toast closes itself after a few seconds. Never the only
proof — the test also checks what the action left behind (the saved row, the changed value). Never closed or waited
away by a test.

    expect(toast_with(page, "Address saved"), 'Message "Address saved"').to_be_visible()
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from playwright.sync_api import Locator, Page


def toast_with(page: Page, text: str | re.Pattern[str]) -> Locator:
    return page.locator("[role=alert], [role=status]").filter(has_text=text).first
