"""specs/known-bugs.md — the tests that fail on something known and waiting on people: a bug filed, a bug not filed yet,
or a question asked. The run marks each one itself (src/fixtures/reporting.py, read by the plugin): grey while it fails
at its step, red once it passes or fails anywhere else. Rows under `## Closed` are the history and mark no test.
`npm run known-bugs` keeps the file (the verify skill: "When the stand differs")."""

from __future__ import annotations

import re
import time
from calendar import timegm
from dataclasses import asdict, dataclass
from datetime import date

from src.setup.map_block import ROOT

KNOWN_BUGS_FILE = ROOT / "specs" / "known-bugs.md"


@dataclass(frozen=True)
class KnownBug:
    """`test`: the test's full title, or the case id its title starts with ("TC-101"); `layer`: api, ui or e2e;
    `ticket`: the Ticket cell — the ticket's id, "not filed", or "question: <what was asked, of whom>"; `kind`: filed,
    not filed or question; `step`: the step the bug fails, as the test titles it; `since`: the day the row was added;
    `url`: the ticket's address (the file's `ticket link:`) — a filed ticket only."""

    test: str
    layer: str
    ticket: str
    step: str
    since: str
    url: str | None = None
    kind: str = "filed"

    def as_dict(self) -> dict[str, str | None]:
        return asdict(self)


def _cells(line: str) -> list[str]:
    return [re.sub(r"^`|`$", "", cell.strip()) for cell in line.split("|")[1:-1]]


def kind_of(ticket: str) -> str:
    return "question" if re.match(r"question\b", ticket, re.I) else "not filed" if re.match(r"not filed\b", ticket, re.I) else "filed"


def days_since(since: str, now: float | None = None) -> int | None:
    """Whole days since the row's date (YYYY-MM-DD, read as UTC midnight), or None when it is not a date. `now` in
    seconds since the epoch."""
    try:
        at = date.fromisoformat(since.strip())
    except ValueError:
        return None
    return int(((time.time() if now is None else now) - timegm(at.timetuple())) // 86_400)


def waiting_for(bug: dict, now: float | None = None) -> str:
    """How the row reads in a report: the ticket, or what it still waits for and how long."""
    kind = bug.get("kind") or "filed"
    if kind == "filed":
        return bug["ticket"]
    days = days_since(bug.get("since") or "", now)
    age = "" if days is None else f" for {days} day{'' if days == 1 else 's'}"
    return f"{bug['ticket']} — unanswered{age}" if kind == "question" else f"bug not filed{age}"


def known_bugs_in(text: str) -> list[KnownBug]:
    """The rows of a known-bugs file's text that mark tests — those above `## Closed`."""
    unix = text.replace("\r\n", "\n")
    link = re.search(r"^- ticket link:\s*(\S+)", unix, re.M)
    # `## Closed` keeps the history: its rows mark no test.
    active = re.split(r"^## Closed\b", unix, maxsplit=1, flags=re.M)[0]
    bugs = []
    for line in active.split("\n"):
        if not line.startswith("|"):
            continue
        test, layer, ticket, step, since = (_cells(line) + ["", "", "", "", ""])[:5]
        if not test or test == "Test" or re.fullmatch(r"-+", test):
            continue
        kind = kind_of(ticket)
        url = link.group(1).replace("{id}", ticket) if kind == "filed" and link and "{id}" in link.group(1) else None
        bugs.append(KnownBug(test, layer.lower(), ticket, step, since, url, kind))
    return bugs


def known_bugs() -> list[KnownBug]:
    return known_bugs_in(KNOWN_BUGS_FILE.read_text(encoding="utf-8")) if KNOWN_BUGS_FILE.is_file() else []


def ticket_url(ticket: str) -> str | None:
    """A ticket's address from the file's `ticket link:` line (`https://tracker.example/issue/{id}`); none without one or a tracker."""
    if not KNOWN_BUGS_FILE.is_file():
        return None
    link = re.search(r"^- ticket link:\s*(\S+)", KNOWN_BUGS_FILE.read_text(encoding="utf-8"), re.M)
    return link.group(1).replace("{id}", ticket) if link and "{id}" in link.group(1) else None


def known_bug_of(title: str, layer: str) -> KnownBug | None:
    """The known bug a test is marked with — its row names the test (its title or its case id) and its layer."""
    return next((bug for bug in known_bugs() if bug.layer == layer and (title == bug.test or title.startswith(f"{bug.test} · "))), None)
