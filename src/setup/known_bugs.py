"""specs/known-bugs.md — the tests that fail on something known and waiting on people: a bug filed, a bug not filed yet,
or a question asked. The run marks each one itself (src/fixtures/reporting.py, read by the plugin): grey while it fails
at its step, green with a "looks fixed" tag once it passes, red "came back" when it fails at its step again after a
pass, red when it fails anywhere else. Rows under `## Closed` are the history and mark no test.
`npm run known-bugs` keeps the file (the verify skill: "When the stand differs")."""

from __future__ import annotations

import json
import re
import time
from calendar import timegm
from dataclasses import asdict, dataclass, replace
from datetime import date

from src.setup.map_block import ROOT

KNOWN_BUGS_FILE = ROOT / "specs" / "known-bugs.md"


@dataclass(frozen=True)
class KnownBug:
    """`test`: the test's full title, or the case id its title starts with ("TC-101"); `layer`: api, ui or e2e;
    `ticket`: the Ticket cell — the ticket's id, "not filed", or "question: <what was asked, of whom>"; `kind`: filed,
    not filed or question; `step`: the step the bug fails, as the test titles it; `since`: the day the row was added;
    `url`: the ticket's address (the file's `ticket link:`) — a filed ticket only; `came_back`: its test passed in an
    earlier run on this machine (looked_fixed) — failing at its step again, the bug came back."""

    test: str
    layer: str
    ticket: str
    step: str
    since: str
    url: str | None = None
    kind: str = "filed"
    came_back: bool = False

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
    bug = next((each for each in known_bugs() if each.layer == layer and (title == each.test or title.startswith(f"{each.test} · "))), None)
    return replace(bug, came_back=True) if bug and looked_fixed(bug.as_dict()) else bug


# The rows whose test passed in a run on this machine (state/known-bugs-fixed.json, per machine like the rest of state/,
# the same file as the TypeScript pack's): a passing known bug's test is green — its row stays until the ticket is
# retested and closed, so a later run failing at the row's step again reads "the bug came back", red, never grey. A row
# is keyed by its test, layer, ticket and date: a row added again for the same test is a new row.
FIXED_FILE = ROOT / "state" / "known-bugs-fixed.json"


def _key_of(bug: dict) -> str:
    return " | ".join(str(bug.get(name) or "") for name in ("test", "layer", "ticket", "since"))


def _fixed_rows() -> dict[str, str]:
    try:
        return dict(json.loads(FIXED_FILE.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return {}


def looked_fixed(bug: dict) -> str | None:
    """The day the row's test first passed on this machine — None while it has never passed."""
    return _fixed_rows().get(_key_of(bug))


def remember_fixed(passed: list[dict], today: str | None = None) -> None:
    """Keeps the rows whose test passed in this run, and drops the rows no longer in specs/known-bugs.md."""
    before = _fixed_rows()
    open_rows = {_key_of(bug.as_dict()) for bug in known_bugs()}
    kept = {key: day for key, day in before.items() if key in open_rows}
    for bug in passed:
        kept.setdefault(_key_of(bug), today or date.today().isoformat())
    if kept == before and list(kept) == list(before):
        return
    FIXED_FILE.parent.mkdir(parents=True, exist_ok=True)
    FIXED_FILE.write_text(json.dumps(kept, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
