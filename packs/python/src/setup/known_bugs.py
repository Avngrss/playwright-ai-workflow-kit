"""specs/known-bugs.md — the tests that fail on a bug confirmed by hand and filed. The run marks each one itself
(src/fixtures/reporting.py, read by the plugin): grey while it fails at its step, red once it passes or fails anywhere
else. A row is added when the ticket exists and removed when the ticket is retested and closed."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass

from src.setup.map_block import ROOT

KNOWN_BUGS_FILE = ROOT / "specs" / "known-bugs.md"


@dataclass(frozen=True)
class KnownBug:
    """`test`: the test's full title, or the case id its title starts with ("TC-101"); `layer`: api, ui or e2e;
    `step`: the step the bug fails, as the test titles it; `url`: the ticket's address (the file's `ticket link:`)."""

    test: str
    layer: str
    ticket: str
    step: str
    since: str
    url: str | None = None

    def as_dict(self) -> dict[str, str | None]:
        return asdict(self)


def _cells(line: str) -> list[str]:
    return [re.sub(r"^`|`$", "", cell.strip()) for cell in line.split("|")[1:-1]]


def known_bugs() -> list[KnownBug]:
    if not KNOWN_BUGS_FILE.is_file():
        return []
    text = KNOWN_BUGS_FILE.read_text(encoding="utf-8").replace("\r\n", "\n")
    link = re.search(r"^- ticket link:\s*(\S+)", text, re.M)
    bugs = []
    for line in text.split("\n"):
        if not line.startswith("|"):
            continue
        test, layer, ticket, step, since = (_cells(line) + ["", "", "", "", ""])[:5]
        if not test or test == "Test" or re.fullmatch(r"-+", test):
            continue
        url = link.group(1).replace("{id}", ticket) if link and "{id}" in link.group(1) else None
        bugs.append(KnownBug(test, layer.lower(), ticket, step, since, url))
    return bugs


def ticket_url(ticket: str) -> str | None:
    """A ticket's address from the file's `ticket link:` line (`https://tracker.example/issue/{id}`); none without one or a tracker."""
    if not KNOWN_BUGS_FILE.is_file():
        return None
    link = re.search(r"^- ticket link:\s*(\S+)", KNOWN_BUGS_FILE.read_text(encoding="utf-8"), re.M)
    return link.group(1).replace("{id}", ticket) if link and "{id}" in link.group(1) else None


def known_bug_of(title: str, layer: str) -> KnownBug | None:
    """The known bug a test is marked with — its row names the test (its title or its case id) and its layer."""
    return next((bug for bug in known_bugs() if bug.layer == layer and (title == bug.test or title.startswith(f"{bug.test} · "))), None)
