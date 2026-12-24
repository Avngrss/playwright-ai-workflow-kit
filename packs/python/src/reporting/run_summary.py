"""The run in a few lines (reports/run-summary.md, the terminal) and as data (reports/run-summary.json): the TypeScript
pack's run-summary.ts in Python, with the same words and the same JSON shape (scripts/pack/contracts.md §Run summary),
so core, verify and the agents read a Python run as they read a TypeScript one.

An entry is one test in one project, as the plugin keeps it: `id`, `title`, `file` (absolute, as the TypeScript
summary keeps it), `line`, `project`, `plan`, `app`, `outcome` (`expected` · `unexpected` · `flaky` · `skipped`),
`verdict`, `cause`, `check_by_hand`, `note`, `step`, `ticket`, `locator`, `dialog`, `changed`, `leftover`, and for a skipped
test its reason (`skip`).
"""

from __future__ import annotations

import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.reporting.failure_cause import verdicts, vocabulary
from src.setup.request_capture import ANSWER_TIMEOUT_MS, SLOW_ANSWER_MS

PRODUCT_CHANGED = "Not a bug — the product changed: refresh the plan"
STAND = "Not a bug — the stand or its data"
NOT_FOUND = "element not found"
PASSED_AGAIN = "passed on its second pass"
SIGN_IN = "sign-in or access"
# The words a test skipped for missing credentials starts with (src/fixtures/auth.py) — the summary groups them by account.
NO_CREDENTIALS = "No credentials on this machine:"
NOT_RERUN = {
    "setting missing": "a rerun has the same settings",
    "stand data": "a rerun finds the same data",
    "sign-in or access": "a sign-in tried again counts toward a lock",
    "server error": "a 5xx is the server's answer: a retest by hand decides",
    "cleanup": "its checks ran, only its cleanup failed",
}
# Causes a change of the product can be behind; the others name their own reason (a known bug, the stand's data, a
# sign-in, a cleanup, a setting, the test's own code) — no merges are named near them.
CHANGE_CAN_EXPLAIN = {
    "API changed", "screen changed", "stand unavailable", "out of time", "element not found", "request did not match",
    "answer did not match", "check did not match", "server error", "screenshot differs",
}  # fmt: skip
WAITING = {"stand unavailable", "out of time"}
COMMON_WORDS = set(
    "and the with for from page pages list app apps common shared test tests spec component components src index service services helper helpers hook hooks data contract contracts factory factories resource resources localization type types model models view views core module modules style styles util utils content dialog dialogs form forms item items main base layout layouts store state config settings".split()
)
SHARED_FOLDERS = {"src", "app", "apps", "lib", "components", "common", "shared", "core", "helpers", "utils", "hooks", "services", "resources", "assets", "styles"}

Data = dict[str, Any]


def rerun_causes() -> set[str]:
    return {each["label"] for each in vocabulary()["causes"] if each.get("secondPass")}


def stand_causes() -> set[str]:
    return {each["label"] for each in vocabulary()["causes"] if each.get("secondPass") and each["verdict"] == STAND}


def second_pass_max() -> int:
    return int(vocabulary().get("secondPassMax") or 20)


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
        return "no second pass — the smoke never runs again: a dead stand stops the run"
    return "no second pass — the run stopped before it" if runner else "no second pass — run without npm run (scripts/run-tests.mjs gives one)"


def _run_link() -> str:
    env = os.environ
    if env.get("CI_JOB_URL"):
        return env["CI_JOB_URL"]
    if env.get("GITHUB_RUN_ID") and env.get("GITHUB_REPOSITORY"):
        return f"{env.get('GITHUB_SERVER_URL', 'https://github.com')}/{env['GITHUB_REPOSITORY']}/actions/runs/{env['GITHUB_RUN_ID']}"
    return "reports/run-summary.json"


def _looks_fixed(test: Data) -> bool:
    """A known bug whose test passed: green and counted as passed — listed apart, for its ticket's retest."""
    return test.get("cause") == "known bug looks fixed"


def _next_step(look: list[Data], home: Path) -> Data:
    if not look:
        return {"next": None, "nextPath": None}
    if any(test.get("cause") == "setting missing" for test in look):
        return {"next": "Next — set what the failures name as empty (.env on a machine, the CI's variables in CI), then run again: no test needs fixing", "nextPath": None}
    tell = "Next — tell the agent in this test home:"
    # Only known bugs that passed: nothing is red — the agent retests their tickets and closes the rows.
    if all(_looks_fixed(test) for test in look):
        where = " ".join(f"{from_home(home, test['file'])}:{test['line']}" for test in look)
        return {"next": f"{tell} retest the fixed known bugs: {where}", "nextPath": "heal"}
    if len(look) >= 3:
        return {"next": f"{tell} triage the run {_run_link()}", "nextPath": "triage"}
    where = " ".join(f"{from_home(home, test['file'])}:{test['line']}" for test in look)
    return {"next": f"{tell} heal the red tests: {where}", "nextPath": "heal"}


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


# ── Holding a red test to the product's merges ────────────────────────────────────────────────────────


def words_of_path(file: str) -> set[str]:
    """The words of a path's folders and file name: "OrderHistoryPanel/ReturnForm.tsx" → order, history, panel, return."""
    stem = re.sub(r"\.[a-z]+$", "", file, flags=re.I)
    words: list[str] = []
    for segment in re.split(r"[\\/]", stem):
        words.extend(re.split(r"[\s_.-]+", re.sub(r"([a-z\d])([A-Z])", r"\1 \2", segment)))
    plain = [re.sub(r"(?<=\w{3})s$", "", word.lower()) for word in words]
    return {word for word in plain if len(word) >= 4 and word not in COMMON_WORDS}


def _feature_words(home: Path, file: str) -> set[str]:
    parts = from_home(home, file).split("/")
    rest = parts[3:]
    return words_of_path("/".join(rest[:-1])) if parts[0] == "tests" and len(rest) > 1 else set()


def _plan_tickets(home: Path, plan: str | None) -> list[str]:
    if not plan:
        return []
    try:
        found = re.findall(r"\b[A-Z][A-Z0-9]+-\d+\b", (home / plan).read_text(encoding="utf-8"))
    except OSError:
        return []
    return list(dict.fromkeys(reversed(found)))


def hold_to_product(test: Data, product: Data | None, home: Path) -> Data:
    """A red test held to its app's merges since the last green run (run-summary.ts holdToProduct): nearby — the merged
    tickets its plan names (the latest first), then those that touched its area or feature, three at most, context
    only; a dialog open while it waited — the product probably changed; nothing merged near it — quiet."""
    cause = test.get("cause")
    if test.get("outcome") != "unexpected" or not cause or cause not in CHANGE_CAN_EXPLAIN:
        return {}
    merges = (product or {}).get(test["app"]) if test.get("app") else None
    keyed = (merges or {}).get("keyed") or []
    merged = {each["key"] for each in keyed}
    by_plan = [key for key in _plan_tickets(home, test.get("plan")) if key in merged]
    words = _feature_words(home, test["file"])
    by_area = [each["key"] for each in keyed if any(words_of_path(path) & words for path in each.get("paths") or [])]
    nearby = list(dict.fromkeys([*by_plan, *by_area]))[:3]
    found: Data = {"mergedNearby": nearby} if nearby else {"productQuiet": True} if merges else {}
    if test.get("dialog") is not None and cause in WAITING:
        return {**found, "productChange": {"tickets": nearby, "how": "dialog", "dialog": test["dialog"]}}
    return found


def area_of(paths: list[str]) -> str:
    """Where a merge touched the product, in a word: its most common first folder that is not a shared one."""
    counted: dict[str, int] = {}
    for each in paths:
        if re.search(r"(^|/)(__tests__|tests?|[^/]*\.Tests?)/", each, re.I):
            continue
        top = next((segment for segment in each.split("/")[:-1] if segment.lower() not in SHARED_FOLDERS and "." not in segment), None)
        if top:
            counted[top] = counted.get(top, 0) + 1
    return sorted(counted.items(), key=lambda item: -item[1])[0][0] if counted else ""


def merges_line(merges: Data) -> str:
    """An app's merges in a line: "SHOP-1 Orders · SHOP-2 Wishlist · 2 without a ticket" (ten at most, then "+N")."""
    every = [" ".join(part for part in (each["key"], area_of(each.get("paths") or [])) if part) for each in merges.get("keyed") or []]
    if merges.get("unkeyed"):
        every.append(f"{len(merges['unkeyed'])} without a ticket")
    shown = [*every[:10], f"+{len(every) - 10}"] if len(every) > 10 else every
    return " · ".join(shown) if shown else "no changes"


def stand_line(merges: Data, app: str | None = None) -> str | None:
    """The stand's build when merges are missing from it (run-summary.ts standLine)."""
    stand = merges.get("stand") or {}
    built, after = stand.get("built"), stand.get("after") or []
    if not built or not after:
        return None
    keys = list(dict.fromkeys(key for merge in after for key in merge.get("keys") or []))
    shown = ", ".join(keys[:10] + [f"+{len(keys) - 10}"]) if len(keys) > 10 else ", ".join(keys)
    if not shown:
        shown = f"{len(after)} merge{'' if len(after) == 1 else 's'} without a ticket"
    return f"Stand{f' {app}' if app else ''} built {built} — not on it: {shown}"


def merges_since_words(merges: Data) -> str:
    return f"since the last green run ({merges['since']})" if merges.get("sinceGreen") else f"since {merges['since']} (no green run kept yet)"


def product_ref(merges: Data) -> str:
    """The product's ref an app was read at: "main a1b2c3d", several sources each with its name."""
    sources = merges.get("sources") or []

    def at(source: Data) -> str:
        return re.sub(r"^origin/", "", source["ref"]) + " " + source["sha"]

    return at(sources[0]) if len(sources) == 1 else ", ".join(source["name"] + " " + at(source) for source in sources)


# ── The summary ───────────────────────────────────────────────────────────────────────────────────────


def test_of(entry: Data) -> Data:
    """An entry as reports/run-summary.json `tests[]` keeps it — what the agent and a second pass read back."""
    row = {
        "id": entry["id"],
        "title": entry["title"],
        "file": entry["file"],
        "line": entry["line"],
        "project": entry.get("project"),
        "plan": entry.get("plan"),
        "app": entry.get("app"),
        "dialog": entry.get("dialog"),
        "changed": entry.get("changed"),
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


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _completed(data: Data, total: int, skipped: int, home: Path, now: datetime | None = None) -> Data:
    tests = []
    for test in data["tests"]:
        own = {key: value for key, value in test.items() if key not in ("productChange", "mergedNearby", "productQuiet")}
        tests.append({**own, **hold_to_product(own, data.get("product"), home)})
    looks_fixed = [t for t in tests if _looks_fixed(t)]
    failed = [t for t in tests if t["outcome"] != "flaky" and not _looks_fixed(t)]
    known_bugs = len([t for t in failed if t.get("cause") == "known bug"])
    need_look = len(failed) - known_bugs
    unstable = len(tests) - len(failed) - len(looks_fixed)
    passed = total - len(failed) - unstable - skipped - len(data["slow"])
    stale = list(dict.fromkeys(t["plan"] for t in failed if (t.get("verdict") == PRODUCT_CHANGED or t.get("productChange")) and t.get("plan")))
    # A test that passed on a retry or alone is listed, not sent to the agent: healed only if it repeats.
    # A known bug that passed goes to the agent too: its ticket is retested (alone → "retest the fixed known bugs").
    look = [t for t in tests if t["outcome"] != "flaky" and t.get("cause") != "known bug"]
    out = {
        **{key: value for key, value in data.items() if value is not None},
        "tests": tests,
        "finishedAt": _iso(now or datetime.now(timezone.utc)),
        "counts": {"total": total, "passed": passed, "needLook": need_look, "knownBugs": known_bugs, "unstable": unstable, "skipped": skipped, "slow": len(data["slow"]), "looksFixed": len(looks_fixed)},
        "stalePlans": stale,
        "sameLocator": _same_locator_of(failed, home),
    }
    step = _next_step(look, home)
    if step["next"] is not None:
        out["next"] = step["next"]
    out["nextPath"] = step["nextPath"]
    return out


def slow_answer_rows(entries: list[Data]) -> list[Data]:
    """The slow answers of the run's tests, by request, the slowest first (request_capture's SLOW_ANSWER_MS)."""
    rows: dict[str, Data] = {}
    for entry in entries:
        for line in dict.fromkeys(entry.get("slowAnswers") or []):
            found = re.match(r"^(.+) — ([\d.]+) s$", line.strip())
            if not found:
                continue
            row = rows.setdefault(found.group(1), {"where": found.group(1), "times": 0, "longest": 0})
            row["times"] += 1
            row["longest"] = max(row["longest"], _number(found.group(2)))
    return sorted(rows.values(), key=lambda row: -row["longest"])


def answer_time_rows(entries: list[Data]) -> list[Data]:
    """Every answer's time of the run's tests, by request: how many and their median (ms, the lower middle's mean floored)."""
    times: dict[str, list[int]] = {}
    for entry in entries:
        for where, values in (entry.get("answerTimes") or {}).items():
            times.setdefault(where, []).extend(int(value) for value in values)
    rows = []
    for where, values in times.items():
        if not values:
            continue
        ordered = sorted(values)
        middle = len(ordered) // 2
        median = ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) // 2
        rows.append({"where": where, "answers": len(ordered), "median": median})
    return sorted(rows, key=lambda row: row["where"])


def _number(text: str) -> float | int:
    value = float(text)
    return int(value) if value.is_integer() else value


def _joined_rows(rows: list[Data]) -> list[Data]:
    """Rows of two passes as one: a request's times added up, its longest kept."""
    joined: dict[str, Data] = {}
    for row in rows:
        seen = joined.get(row["where"])
        joined[row["where"]] = {"where": row["where"], "times": seen["times"] + row["times"], "longest": max(seen["longest"], row["longest"])} if seen else dict(row)
    return sorted(joined.values(), key=lambda row: -row["longest"])


def _times_of(row: Data) -> str:
    return f"{row['times']}×, up to " if row["times"] > 1 else ""


def slow_answers_line(rows: list[Data] | None) -> str | None:
    """One line under the summary: the stand's slow answers — the tests waited them out, the stand's slowness stays in sight."""
    if not rows:
        return None
    shown = [f"{row['where']} ({_times_of(row)}{row['longest']} s)" for row in rows[:5]]
    more = f" and {len(rows) - 5} more" if len(rows) > 5 else ""
    return f"🐢 Slow answers, over {SLOW_ANSWER_MS // 1000} s (a test waits up to {ANSWER_TIMEOUT_MS // 1000} s): {', '.join(shown)}{more}"


def _cut(title: str, limit: int = 70) -> str:
    return f"{title[: limit - 1]}…" if len(title) > limit else title


def waiting_line(ticket: str | None) -> str:
    """A known bug's line in "⏸ Waiting on people" (run-summary.ts waitingLine): a filed ticket waits for its fix; a bug
    not filed and a question say what they wait for and how long, in a few words — "question: <text> — to the analyst —
    unanswered for 3 days" → "question to the analyst — unanswered for 3 days"; "… for 0 days" → "… since today"."""
    if not ticket:
        return "known bug"
    if not re.search(r"^bug not filed| — unanswered", ticket):
        return f"{ticket} — waiting for the fix"
    parts = ticket.split(" — ")
    age = parts[-1]
    if re.match(r"question:", ticket, re.I):
        to = next((part for part in parts[1:-1] if re.match(r"to\b", part, re.I)), None)
        short = " ".join(part for part in ("question", to) if part) + f" — {age}"
    else:
        short = ticket
    return re.sub(r" for 0 days$", " since today", short)


def retested_line(ticket: str | None) -> str:
    """A known bug's line in "⏸ Waiting on people" after the run (run-summary.ts retestedLine): every known bug's test ran
    again, so failing at its step is the retest's answer — the bug still shows. A question waits for its answer only."""
    if not ticket:
        return "known bug — retested: still fails at its step"
    if re.match(r"question\b", ticket, re.I):
        return waiting_line(ticket)
    if re.match(r"bug not filed", ticket):
        return f"retested: still fails at its step — {waiting_line(ticket)}"
    return f"{ticket} — retested: still fails at its step, waiting for the fix"


def _cell(text: str) -> str:
    return re.sub(r"\s*\n\s*", " ", text.replace("|", "\\|"))


def _happened(test: Data) -> str:
    cause = test.get("cause")
    if not cause:
        return ""
    step = test.get("step")
    again = "failed twice" if (test.get("secondPass") or "").startswith("failed again") else None
    first = f'{cause} — step "{step}"' if step else cause
    return " · ".join(part for part in (first, again) if part)


def _verdict_reading(test: Data, data: Data, plan: str) -> tuple[str, str]:
    app = test.get("app")
    since = ((data.get("product") or {}).get(app) or {}).get("since") if app else None
    verdict = test.get("verdict")
    cause = test.get("cause")
    changed = test.get("changed") or {}
    ticket = test.get("ticket")
    if verdict == "Known bug came back — reopen the ticket":
        return "known bug came back after it looked fixed" + (f": {ticket}" if ticket else ""), "repeat the step by hand: fails → reopen the ticket (or file the bug)"
    if verdict == "Known bug looks fixed — retest the ticket":
        return "known bug looks fixed" + (f": {ticket}" if ticket else ""), "run it once more — green twice: npm run known-bugs -- close"
    if verdict == "The stand runs an older build — redeploy, then rerun":
        older = changed.get("standOlder") or {}
        tickets = ", ".join(older.get("tickets") or []) or "the change"
        return f"the stand's build ({older.get('built') or 'older'}) lacks {tickets}", "redeploy the stand, then rerun"
    if verdict == "The test changed since it last passed — check the test first":
        change = changed.get("test") or {}
        how = "uncommitted here" if change.get("local") else change.get("commit") or "since the last green run"
        return f"the test changed: {how}", "check that change first (the agent: heal)"
    if verdict == "The product changed here — its ticket decides: a bug or intended":
        change = changed.get("product") or {}
        name = change.get("ticket") or change.get("commit") or "a commit"
        repo = change.get("repo") or "the product"
        read = change.get("ticket") or "the commit"
        return f"the product changed here: {name} ({repo})", f"read {read}: intended → {plan}; not → a bug"
    if verdict == "No change found where it failed — a bug, or the stand's data or deploy":
        return f"no change found where it failed since {since or 'the last green run'}", "repeat it by hand: the same → a bug; as the case expects → the stand's data"
    if verdict == "Not explained by the run — the agent decides":
        quiet = f" — nothing merged near it since {since}" if test.get("productQuiet") and since else ""
        return f"not explained by the run{quiet}", "ask the agent (heal / triage)"
    if verdict == PRODUCT_CHANGED:
        return "the product changed", plan
    if verdict == STAND:
        if cause == "stand data":
            return "the stand's data", "fix the data on the stand (Allure says what)"
        if cause == "setting missing":
            return "a setting is empty", "set it (.env on a machine, the CI's variables in CI)"
        if cause == "sign-in or access":
            return "the sign-in or the account's rights", "sign in once by hand as the test's account (Allure says how)"
        if cause == "cleanup":
            return "only its cleanup failed", "npm run data:sweep"
        return "the stand", "rerun later"
    if verdict == "Not a bug — the test needs fixing":
        if cause == "screenshot without a baseline":
            return "no approved baseline yet", "approve it or fix the screen (Allure says how)"
        return ("the test's own code" if cause == "test code" else "a new or changed test"), "heal the test"
    return verdict or "", "Allure says what to check"


def _reading(test: Data, data: Data) -> tuple[str, str]:
    plan = f"refresh feature plan {test['plan']}" if test.get("plan") else "refresh the feature's plan"
    hint = test.get("productChange")
    if hint:
        named = ' "' + hint["dialog"] + '"' if hint.get("dialog") else ""
        dialog = f"a dialog{named} was open while it waited"
        tickets = ": " + ", ".join(hint["tickets"]) if hint["tickets"] else ""
        also = " and the ticket" if hint["tickets"] else ""
        return f"the product probably changed{tickets} ({dialog})", f"look at the dialog{also}, then {plan}"
    why, todo = _verdict_reading(test, data, plan)
    changed = test.get("changed") or {}
    nearby = test.get("mergedNearby") and not changed.get("product") and not changed.get("test")
    return (why + " · merged nearby: " + ", ".join(test["mergedNearby"]) if nearby else why), todo


def _order(test: Data) -> int:
    every = verdicts()
    verdict = PRODUCT_CHANGED if test.get("productChange") else test.get("verdict")
    return every.index(verdict) if verdict in every else -1


def _account_lines(entries: list[Data]) -> list[str]:
    """The tests skipped for an account this machine has no credentials for, one line per account (src/fixtures/auth.py)."""
    reasons: dict[str, int] = {}
    for entry in entries:
        reason = entry.get("skip") or ""
        if entry["outcome"] == "skipped" and reason.startswith(NO_CREDENTIALS):
            reasons[reason] = reasons.get(reason, 0) + 1
    return [f"{reason[len(NO_CREDENTIALS):].strip()} — {count} test{'' if count == 1 else 's'} not run" for reason, count in reasons.items()]


def _stopped_at_sign_in(test: Data) -> bool:
    return test.get("cause") == SIGN_IN and test["outcome"] == "unexpected"


def _rows_of(tests: list[Data]) -> list[Data]:
    """The tests to list as rows: those that missed one locator as one row naming it; three or more red tests of one app
    stopped at sign-in as one row (one account, one fix); the others one each."""
    missed_by = _by_locator(tests)
    sign_in: dict[str, list[Data]] = {}
    for test in tests:
        if _stopped_at_sign_in(test):
            sign_in.setdefault(test.get("app") or "", []).append(test)
    rows: list[Data] = []
    for test in tests:
        missed = missed_by.get(test.get("locator") or "", []) if test.get("locator") else []
        stopped = sign_in.get(test.get("app") or "", []) if _stopped_at_sign_in(test) else []
        if len(stopped) >= 3:
            if stopped[0] is test:
                titles = ", ".join(_cut(t["title"], 40) for t in stopped[:3])
                app = f" of {test['app']}" if test.get("app") else ""
                more = ", …" if len(stopped) > 3 else ""
                rows.append({**test, "title": f"{len(stopped)} tests{app} stopped at sign-in — {titles}{more}", "grouped": True})
        elif len(missed) < 2:
            rows.append(test)
        elif missed[0] is test:
            rows.append({**test, "title": f"{len(missed)} tests miss the same locator {test['locator']}", "step": None, "members": missed})
    return rows


def when_of(started_at: str) -> str:
    moment = datetime.fromisoformat(started_at.replace("Z", "+00:00")).astimezone()
    return f"{moment:%d/%m}, {moment:%H:%M}"


def hiccups_line(tests: list[Data]) -> str | None:
    """The tests that passed on a retry after the stand's error, in one line (run-summary.ts hiccupsLine)."""
    if not tests:
        return None
    titles = ", ".join(_cut(t["title"]) for t in tests[:3])
    more = f" +{len(tests) - 3}" if len(tests) > 3 else ""
    return f"〰 Passed after the stand failed once (retried): {len(tests)} — {titles}{more}"


def rendered(data: Data, home: Path) -> tuple[str, str]:
    """The run in a few lines, the same in the terminal and reports/run-summary.md (run-summary.ts rendered): a header
    (when · apps with the product's ref · how long), one line of counts — ✅ passed · ⏸ waiting on people · ❗ need
    attention — and the product's merges; a "❗ Needs attention" table; "⏸ Waiting on people"; all green → one line."""
    counts = data["counts"]
    minutes = None
    if data.get("finishedAt"):
        started = datetime.fromisoformat(data["startedAt"].replace("Z", "+00:00"))
        finished = datetime.fromisoformat(data["finishedAt"].replace("Z", "+00:00"))
        # Half up, as JavaScript's Math.round.
        minutes = max(1, int((finished - started).total_seconds() / 60 + 0.5))
    apps = list(dict.fromkeys(t["app"] for t in [*data["tests"], *data["slow"]] if t.get("app")))
    product = data.get("product") or {}
    shown_apps = list(product) if product else apps
    named = [f"{app} ({product_ref(product[app])})" if app in product else app for app in shown_apps]
    head = " · ".join([f"Run {when_of(data['startedAt'])}", *named, *([f"{minutes} min"] if minutes is not None else [])])
    lines: list[str] = []

    def done() -> tuple[str, str]:
        return "\n".join(["", *(re.sub(r"^#+ ", "", line) for line in lines)]), "\n".join(lines) + "\n"

    failed = [t for t in data["tests"] if t["outcome"] != "flaky" and not _looks_fixed(t)]
    # Known bugs whose test passed: green, one line each — the ticket to retest, the row to close.
    fixed = [t for t in data["tests"] if _looks_fixed(t)]
    fixed_lines: list[str] = []
    if fixed:
        fixed_lines = ["", "## ✔ Looks fixed — retest the ticket", ""]
        for test in fixed:
            ticket = test.get("ticket")
            on = re.sub(r" — waiting for the fix$", "", waiting_line(ticket)) + ": " if ticket else ""
            fixed_lines.append(f"- {_cut(test['title'])} — {on}passes now; retest the ticket, then close its row in specs/known-bugs.md")
    # The stand down: its smoke failed for the stand (or the only account's sign-in) — nothing else ran.
    dead = next((t for t in failed if from_home(home, t["file"]).startswith("tests/smoke/") and t.get("cause") in ("stand unavailable", "sign-in or access")), None)
    if dead and counts["passed"] == 0:
        down = dead["cause"] == "stand unavailable"
        what = "Stand unavailable" if down else "Sign-in failed"
        then = "Rerun later." if down else "Sign in once by hand as the test's account (Allure says how)."
        lines.extend([f"# {head}", "", f"⛔ {what} — nothing else ran: {_cut(dead['title'])} — {_happened(dead)}. {then}"])
        return done()

    waiting = [t for t in failed if t.get("cause") == "known bug"]
    # Passed on a retry after the stand's error (the only failures retried by default): the stand's hiccup, one line —
    # never "unstable", nothing to heal.
    hiccups = [t for t in data["tests"] if t["outcome"] == "flaky" and t.get("cause") == "stand unavailable" and t.get("secondPass") != PASSED_AGAIN]
    attention = [*sorted((t for t in failed if t.get("cause") != "known bug"), key=_order), *(t for t in data["tests"] if t["outcome"] == "flaky" and t not in hiccups)]
    need_attention = len(attention) + len(data["leftovers"])
    slow = f" ({counts['slow']} only alone — the stand was slow)" if counts["slow"] else ""
    shown_passed = counts["passed"] + counts["slow"] + len(hiccups)
    hiccup_line = hiccups_line(hiccups)
    skipped = f" · {counts['skipped']} skipped" if counts["skipped"] else ""
    # A role without credentials on this machine: its tests were skipped, never red — say whose and what to fill.
    accounts = [f"🔑 {line}" for line in data.get("accounts") or []]

    if not need_attention and not waiting:
        lines.append(f"# {head} — ✅ all {shown_passed} passed{slow}{skipped}")
        if accounts:
            lines.extend(["", *accounts])
        if hiccup_line:
            lines.extend(["", hiccup_line])
        slow_line = slow_answers_line(data.get("slowAnswers"))
        if slow_line:
            lines.extend(["", slow_line])
        lines.extend(fixed_lines)
        if data.get("next"):
            lines.extend(["", data["next"]])
        return done()

    lines.extend([f"# {head}", ""])
    parts = [f"✅ {shown_passed} passed{slow}", f"⏸ {len(waiting)} waiting on people" if waiting else "", f"❗ {need_attention} need attention" if need_attention else ""]
    lines.append(" · ".join(part for part in parts if part) + skipped)
    for app, merges in product.items():
        which = f" {app}" if len(product) > 1 else ""
        lines.append(f"Product{which} {merges_since_words(merges)}: {merges_line(merges)}")
        stand = stand_line(merges, app if len(product) > 1 else None)
        if stand:
            lines.append(stand)
    lines.extend(accounts)
    if hiccup_line:
        lines.append(hiccup_line)

    if need_attention:
        lines.extend(["", "## ❗ Needs attention", "", "| Test | What happened | Likely why | What to do |", "|---|---|---|---|"])
        for test in _rows_of(attention):
            if test["outcome"] == "flaky":
                how = "alone on a second try" if test.get("secondPass") == PASSED_AGAIN else "on a retry"
                why, todo = f"unstable — passed {how}", "heal it if it repeats"
                what = "first try: " + (_happened(test) or "failed")
            else:
                why, todo = _reading(test, data)
                members = test.get("members")
                what = NOT_FOUND + " — " + ", ".join(f"{from_home(home, m['file'])}:{m['line']}" for m in members) if members else _happened(test)
            title = test["title"] if test.get("grouped") else _cut(test["title"])
            lines.append(f"| {_cell(title)} | {_cell(what)} | {_cell(why)} | {_cell(todo)} |")
        for title in data["leftovers"]:
            lines.append(f"| {_cell(_cut(title))} | cleanup failed | data may be left on the stand | npm run data:sweep |")

    lines.extend(fixed_lines)

    if waiting:
        lines.extend(["", "## ⏸ Waiting on people", ""])
        for test in waiting:
            lines.append(f"- {_cut(test['title'])} — {retested_line(test.get('ticket'))}")

    slow_line = slow_answers_line(data.get("slowAnswers"))
    if slow_line:
        lines.extend(["", slow_line])
    lines.append("")
    if data["stalePlans"]:
        lines.append("Plans to refresh: " + ", ".join(data["stalePlans"]))
    lines.append("Details and what to check by hand: npm run allure:open")
    if data.get("next"):
        lines.append(data["next"])
    return done()


def run_summary(entries: list[Data], started_at: str, home: Path, runner: bool, product: Data | None = None, now: datetime | None = None) -> Data:
    """The run's summary data from the plugin's entries (one per test per project); `product` — reports/product-since.json."""
    tests = [test_of(e) for e in entries if e.get("cause") or e["outcome"] == "flaky"]
    for test in tests:
        word = _first_pass_word(test, home, runner)
        if word:
            test["secondPass"] = word
    data = {"startedAt": started_at, "tests": tests, "slow": [], "leftovers": [e["title"] for e in entries if e.get("leftover")], "product": (product or {}).get("apps"), "slowAnswers": slow_answer_rows(entries), "answerTimes": answer_time_rows(entries), "accounts": _account_lines(entries)}
    return _completed(data, len(entries), len([e for e in entries if e["outcome"] == "skipped"]), home, now)


def after_second_pass(first: Data, again: list[Data], home: Path, product: Data | None = None, now: datetime | None = None) -> Data:
    """The run after its second pass (scripts/run-tests.mjs): passed alone → the stand's causes "the stand was slow", a
    check's unstable; failed again → the first pass's failure stays ("failed twice"); past secondPassMax → said so."""
    ran_again = {entry["id"]: entry for entry in again}
    rerun = set(first.get("secondPass") or [])
    limit = second_pass_max()

    def word(test: Data) -> Data:
        if test["outcome"] != "unexpected":
            return test
        if test["id"] not in rerun:
            past = len(rerun) >= limit and test.get("cause") in rerun_causes() and not from_home(home, test["file"]).startswith("tests/smoke/")
            return {**test, "secondPass": f"no second pass — only the first {limit} red tests run again"} if past else test
        entry = ran_again.get(test["id"])
        if not entry or entry["outcome"] == "skipped":
            return {**test, "secondPass": "no second pass — the second pass did not run it (test-results/second-pass)"}
        if entry["outcome"] == "expected" and not entry.get("cause"):
            return {**test, "secondPass": PASSED_AGAIN}
        cause = entry.get("cause")
        other = f" — {cause}" if cause and cause != test.get("cause") else ""
        return {**test, "secondPass": f"failed again on its second pass{other}"}

    words = [word(t) for t in first.get("tests", [])]
    stand = stand_causes()
    slow = [t for t in words if t.get("secondPass") == PASSED_AGAIN and t.get("cause") in stand]
    tests = [{**t, "outcome": "flaky"} if t.get("secondPass") == PASSED_AGAIN else t for t in words if t not in slow]
    leftovers = list(dict.fromkeys([*first.get("leftovers", []), *(e["title"] for e in again if e.get("leftover"))]))
    looked = (product or {}).get("apps") or first.get("product")
    slow_answers = _joined_rows([*(first.get("slowAnswers") or []), *slow_answer_rows(again)])
    data = {"startedAt": first["startedAt"], "tests": tests, "slow": [*first.get("slow", []), *slow], "leftovers": leftovers, "product": looked, "slowAnswers": slow_answers, "answerTimes": first.get("answerTimes"), "accounts": first.get("accounts")}
    counts = first.get("counts", {})
    return _completed(data, counts.get("total", 0), counts.get("skipped", 0), home, now)


def summary_results(rows: list[Data], first: list[Data] | None = None) -> list[Data]:
    """The run's results[] rows; a second pass keeps the first pass's rows of the tests it did not run again."""
    now = {row["id"] for row in rows}
    return [*(row for row in first or [] if row["id"] not in now), *rows]
