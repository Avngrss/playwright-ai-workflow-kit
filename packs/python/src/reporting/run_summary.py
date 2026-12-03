"""The run in a few lines (reports/run-summary.md, the terminal) and as data (reports/run-summary.json): the TypeScript
pack's run-summary.ts in Python, with the same words and the same JSON shape (scripts/pack/contracts.md §Run summary),
so core, verify and the agents read a Python run as they read a TypeScript one.

An entry is one test in one project, as the plugin keeps it: `id`, `title`, `file` (absolute, as the TypeScript
summary keeps it), `line`, `project`, `plan`, `outcome` (`expected` · `unexpected` · `flaky` · `skipped`), `verdict`,
`cause`, `check_by_hand`, `note`, `step`, `ticket`, `locator`, `leftover`.
"""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path
from typing import Any

from src.reporting.failure_cause import verdicts, vocabulary

PRODUCT_CHANGED = "Not a bug — the product changed: refresh the plan"
SLOW = "Stand was slow — passed alone on a second pass"
NOT_FOUND = "element not found"
PASSED_AGAIN = "passed on its second pass"
NOT_RERUN = {
    "setting missing": "a rerun has the same settings",
    "stand data": "a rerun finds the same data",
    "sign-in or access": "a sign-in tried again counts toward a lock",
    "server error": "a 5xx is the server's answer: a retest by hand decides",
    "cleanup": "its checks ran, only its cleanup failed",
}

Data = dict[str, Any]


def rerun_causes() -> set[str]:
    return {each["label"] for each in vocabulary()["causes"] if each.get("secondPass")}


def from_home(home: Path, file: str) -> str:
    try:
        return Path(file).resolve().relative_to(home.resolve()).as_posix()
    except ValueError:
        return Path(file).as_posix()


def _first_pass_word(test: Data, home: Path, runner: bool) -> str | None:
    cause = test.get("cause")
    if test["outcome"] != "unexpected" or not cause:
        return None
    if cause in NOT_RERUN:
        return f"no second pass — {NOT_RERUN[cause]}"
    if cause not in rerun_causes():
        return None
    if from_home(home, test["file"]).startswith("tests/smoke/"):
        return "no second pass — the sign-in smoke never runs again: a dead stand stops the run"
    return "no second pass — the run stopped before it" if runner else "no second pass — run without npm run (scripts/run-tests.mjs gives one)"


def _run_link() -> str:
    env = os.environ
    if env.get("CI_JOB_URL"):
        return env["CI_JOB_URL"]
    if env.get("GITHUB_RUN_ID") and env.get("GITHUB_REPOSITORY"):
        return f"{env.get('GITHUB_SERVER_URL', 'https://github.com')}/{env['GITHUB_REPOSITORY']}/actions/runs/{env['GITHUB_RUN_ID']}"
    return "reports/run-summary.json"


def _next_step(look: list[Data], home: Path) -> Data:
    if not look:
        return {"next": None, "nextPath": None}
    if any(test.get("cause") == "setting missing" for test in look):
        return {"next": "Next — set what the failures name as empty (.env on a machine, the CI's variables in CI), then run again: no test needs fixing", "nextPath": None}
    tell = "Next — tell the agent in this test home:"
    if len(look) >= 3:
        return {"next": f"{tell} triage the run {_run_link()}", "nextPath": "triage"}
    where = " ".join(f"{from_home(home, test['file'])}:{test['line']}" for test in look)
    return {"next": f"{tell} heal the red tests: {where}", "nextPath": "heal"}


def _cut(title: str) -> str:
    return f"{title[:89]}…" if len(title) > 90 else title


def _what_of(test: Data) -> str:
    cause = test.get("cause")
    if not cause:
        return ""
    if cause in ("known bug", "known bug looks fixed"):
        return test.get("ticket") or ""
    if test.get("members"):
        return cause
    step = test.get("step")
    return " — ".join(part for part in (f'{cause} — step "{step}"' if step else cause, test.get("secondPass")) if part)


def _by_locator(tests: list[Data]) -> dict[str, list[Data]]:
    missed: dict[str, list[Data]] = {}
    for test in tests:
        if test.get("cause") == NOT_FOUND and test.get("locator"):
            missed.setdefault(test["locator"], []).append(test)
    return missed


def _same_locator_of(tests: list[Data], home: Path) -> list[Data]:
    return [
        {"locator": locator, "tests": [f"{from_home(home, t['file'])}:{t['line']}" for t in missed]}
        for locator, missed in _by_locator(tests).items()
        if len(missed) > 1
    ]


def _joined_by_locator(tests: list[Data]) -> list[Data]:
    missed_by = _by_locator(tests)
    listed: list[Data] = []
    for test in tests:
        missed = missed_by.get(test.get("locator") or "", []) if test.get("locator") else []
        if len(missed) < 2:
            listed.append(test)
        elif missed[0] is test:
            listed.append(
                {
                    "title": f"{len(missed)} tests miss the same locator {test['locator']}",
                    "cause": NOT_FOUND,
                    "verdict": test.get("verdict"),
                    "checkByHand": test.get("checkByHand"),
                    "members": missed,
                }
            )
    return listed


def test_of(entry: Data) -> Data:
    """An entry as reports/run-summary.json `tests[]` keeps it — what the agent and a second pass read back."""
    row = {
        "id": entry["id"],
        "title": entry["title"],
        "file": entry["file"],
        "line": entry["line"],
        "project": entry.get("project"),
        "plan": entry.get("plan"),
        "outcome": entry["outcome"],
        "verdict": entry.get("verdict"),
        "cause": entry.get("cause"),
        "step": entry.get("step"),
        "ticket": entry.get("ticket"),
        "checkByHand": entry.get("check_by_hand"),
        "note": entry.get("note"),
        "locator": entry.get("locator") if entry.get("cause") == NOT_FOUND else None,
    }
    return {key: value for key, value in row.items() if value is not None}


def _completed(data: Data, total: int, skipped: int, home: Path) -> Data:
    failed = [t for t in data["tests"] if t["outcome"] != "flaky"]
    known_bugs = len([t for t in failed if t.get("cause") == "known bug"])
    need_look = len(failed) - known_bugs
    unstable = len(data["tests"]) - len(failed)
    passed = total - len(failed) - unstable - skipped - len(data["slow"])
    stale = list(dict.fromkeys(t["plan"] for t in failed if t.get("verdict") == PRODUCT_CHANGED and t.get("plan")))
    look = [t for t in data["tests"] if t["outcome"] == "flaky" or t.get("cause") != "known bug"]
    out = {
        **data,
        "counts": {"total": total, "passed": passed, "needLook": need_look, "knownBugs": known_bugs, "unstable": unstable, "skipped": skipped, "slow": len(data["slow"])},
        "stalePlans": stale,
        "sameLocator": _same_locator_of(failed, home),
    }
    step = _next_step(look, home)
    if step["next"] is not None:
        out["next"] = step["next"]
    out["nextPath"] = step["nextPath"]
    return out


def _when(started_at: str) -> str:
    moment = datetime.fromisoformat(started_at.replace("Z", "+00:00")).astimezone()
    return f"{moment:%d/%m}, {moment:%H:%M}"


def rendered(data: Data, home: Path) -> tuple[str, str]:
    """The run as text for the terminal and as Markdown (with what to check by hand)."""
    counts = data["counts"]
    known = counts["knownBugs"]
    parts = [
        f"{counts['passed']} passed",
        counts["slow"] and f"{counts['slow']} passed alone — the stand was slow",
        counts["needLook"] and f"{counts['needLook']} need a look",
        known and f"{known} known bug{'s' if known > 1 else ''}",
        counts["unstable"] and f"{counts['unstable']} unstable",
        counts["skipped"] and f"{counts['skipped']} skipped",
    ]
    line = " · ".join(str(part) for part in parts if part)
    when = _when(data["startedAt"])
    text = [f"Run {when} — {counts['total']} tests: {line}"]
    markdown = [f"# Run {when}", "", f"{counts['total']} tests: {line}"]

    def group(title: str, items: list[Data], what: Any, details: bool = True) -> None:
        if not items:
            return
        count = sum(len(item.get("members") or [None]) for item in items)
        text.append(f"{title} ({count})")
        markdown.extend(["", f"## {title} ({count})"])
        for test in items:
            said = what(test)
            text.append(f"  {_cut(test['title'])}{f' — {said}' if said else ''}")
            markdown.append(f"- **{test['title']}**{f' — {said}' if said else ''}")
            for member in test.get("members") or []:
                where = f"{from_home(home, member['file'])}:{member['line']}"
                step = f' — step "{member["step"]}"' if member.get("step") else ""
                text.append(f"    {_cut(member['title'])}{step} ({where})")
                markdown.append(f"  - {member['title']}{step} (`{where}`)")
            if details and test.get("checkByHand"):
                markdown.append(f"  - Check by hand: {test['checkByHand']}")
            if details and test.get("note"):
                markdown.append(f"  - {test['note']}")

    failed = [t for t in data["tests"] if t["outcome"] != "flaky"]
    for verdict in verdicts():
        group(verdict, _joined_by_locator([t for t in failed if t.get("verdict") == verdict]), _what_of)
    group("Unstable — passed on a retry", [t for t in data["tests"] if t["outcome"] == "flaky"], lambda t: f"first try: {_what_of(t)}" if t.get("cause") else "")
    group(SLOW, data["slow"], lambda t: f"first pass: {_what_of(t)}", False)
    group("Cleanup failed — data may be left on the stand (npm run data:sweep)", [{"title": title} for title in data["leftovers"]], lambda t: "")
    if data["stalePlans"]:
        text.append(f"Plans to refresh: {', '.join(data['stalePlans'])}")
        markdown.extend(["", f"Plans to refresh: {', '.join(f'`{plan}`' for plan in data['stalePlans'])}"])
    if counts["needLook"] or counts["knownBugs"] or counts["unstable"]:
        text.append("Details and what to check by hand: npm run allure:open · reports/run-summary.md")
    if data.get("next"):
        text.append(data["next"])
        markdown.extend(["", f"**{data['next']}**"])
    return "\n".join(["", *text]), "\n".join(markdown) + "\n"


def run_summary(entries: list[Data], started_at: str, home: Path, runner: bool) -> Data:
    """The run's summary data from the plugin's entries (one per test per project)."""
    tests = [test_of(e) for e in entries if e.get("cause") or e["outcome"] == "flaky"]
    for test in tests:
        word = _first_pass_word(test, home, runner)
        if word:
            test["secondPass"] = word
    data = {"startedAt": started_at, "tests": tests, "slow": [], "leftovers": [e["title"] for e in entries if e.get("leftover")]}
    return _completed(data, len(entries), len([e for e in entries if e["outcome"] == "skipped"]), home)


def after_second_pass(first: Data, again: list[Data], home: Path) -> Data:
    """The run after its second pass (scripts/run-tests.mjs): passed now → "the stand was slow"; failed again → the
    first pass's failure stays. Each says which."""
    ran_again = {entry["id"]: entry for entry in again}
    rerun = set(first.get("secondPass") or [])

    def word(test: Data) -> Data:
        if test["outcome"] != "unexpected" or test["id"] not in rerun:
            return test
        entry = ran_again.get(test["id"])
        if not entry or entry["outcome"] == "skipped":
            return {**test, "secondPass": "no second pass — the second pass did not run it (test-results/second-pass)"}
        if entry["outcome"] == "expected" and not entry.get("cause"):
            return {**test, "secondPass": PASSED_AGAIN}
        cause = entry.get("cause")
        return {**test, "secondPass": f"failed again on its second pass{f' — {cause}' if cause and cause != test.get('cause') else ''}"}

    tests = [word(t) for t in first.get("tests", [])]
    slow = [t for t in tests if t.get("secondPass") == PASSED_AGAIN]
    leftovers = list(dict.fromkeys([*first.get("leftovers", []), *(e["title"] for e in again if e.get("leftover"))]))
    data = {"startedAt": first["startedAt"], "tests": [t for t in tests if t not in slow], "slow": [*first.get("slow", []), *slow], "leftovers": leftovers}
    counts = first.get("counts", {})
    return _completed(data, counts.get("total", 0), counts.get("skipped", 0), home)


def summary_results(rows: list[Data], first: list[Data] | None = None) -> list[Data]:
    """The run's results[] rows; a second pass keeps the first pass's rows of the tests it did not run again."""
    now = {row["id"] for row in rows}
    return [*(row for row in first or [] if row["id"] not in now), *rows]
