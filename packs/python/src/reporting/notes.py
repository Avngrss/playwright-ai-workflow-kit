"""What a test's fixtures leave about it for the report — the TypeScript pack's test annotations and attachments:

    note(request.node, "background-errors", "Server 500: GET /api/orders")   a fact the failure's text and cause read
    attach("Background errors", text)                                       a text attachment of the test, masked

Notes the plugin reads (src/reporting/plugin.py): `known-bug`, `page-at-failure`, `background-errors`, `app-messages`,
`new-tab`, `session-ended`, `cleanup-failed`, `slow-answers`, `error-context` (the page's aria snapshot at the failure). Allure is reached only from src/reporting/.
"""

from __future__ import annotations

from typing import Any

import pytest

from src.reporting.readable_error import mask_secrets

try:
    import allure
except ImportError:  # a bare pytest (the lister, the kit's own tests) has no Allure
    allure = None

NOTES = pytest.StashKey[dict[str, list[Any]]]()
REPORTS = pytest.StashKey[dict[str, Any]]()


def reset(node: Any) -> None:
    """A try of the test starts afresh: a retry keeps nothing of the try before."""
    for key in (NOTES, REPORTS):
        if key in node.stash:
            del node.stash[key]


def keep_report(node: Any, report: Any) -> None:
    """The plugin keeps each phase's report on the item, so a fixture's teardown knows how the test went."""
    node.stash.setdefault(REPORTS, {})[report.when] = report


def failed(node: Any) -> bool:
    """The test failed in its setup or its body (a known bug failing at its step reads as skipped, not failed)."""
    return any(report.failed for when, report in node.stash.get(REPORTS, {}).items() if when in ("setup", "call"))


def note(node: Any, kind: str, description: Any) -> None:
    """A fact about the test, kept on its pytest item."""
    node.stash.setdefault(NOTES, {}).setdefault(kind, []).append(description)


def notes_of(node: Any) -> dict[str, list[Any]]:
    return node.stash.get(NOTES, {})


def first_note(node: Any, kind: str) -> Any:
    found = notes_of(node).get(kind)
    return found[0] if found else None


def attach(name: str, body: str) -> None:
    """A text attachment of the running test in the Allure report, its secrets and tokens taken out."""
    if allure is not None:
        from src.reporting.secret_scrub import scrubbed_text

        allure.attach(scrubbed_text(mask_secrets(body)), name=name, attachment_type=allure.attachment_type.TEXT)


def attach_png(name: str, body: bytes) -> None:
    """A screenshot taken by the test's fixtures (a known bug's screens) of the running test in the Allure report."""
    if allure is not None:
        allure.attach(body, name=name, attachment_type=allure.attachment_type.PNG)


def attach_file(name: str, path: str, png: bool = True) -> None:
    """An image (a screenshot's expected, actual or diff) of the running test in the Allure report."""
    if allure is not None:
        allure.attach.file(path, name=name, attachment_type=allure.attachment_type.PNG if png else allure.attachment_type.TEXT)


def attach_artifact(name: str, path: Any, mime: str, extension: str) -> None:
    """A file the browser left for a failure (its screenshot, video, trace — already without secrets) of the running test."""
    if allure is not None:
        allure.attach.file(str(path), name=name, attachment_type=mime, extension=extension)
