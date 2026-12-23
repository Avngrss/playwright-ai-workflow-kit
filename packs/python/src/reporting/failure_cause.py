"""Every failure gets a verdict (is it a bug, and who acts), its likely cause and what to check by hand — the rules of
the TypeScript pack's failure-cause.ts, in the same order with the same words, read from the readable message
(readable_error.py). The causes and verdicts are core's (scripts/report/causes.json); a failure no rule names is a
check that did not match.

The facts come from the plugin and the test's fixtures (src/reporting/notes.py): a known bug of specs/known-bugs.md
(`known_bug`, `passed`), the page at the failure (`page`), a shared session that ended (`session_ended`), the page's
background errors (`background`); the messages the rules read are written by the support code in the same words as
the TypeScript pack's — the sign-in and token errors (src/setup/auth/), `expect_stand_data`, `answer_of` / `json(Model)`
("a field the tests read is missing or retyped"), `answer_to` ("The request the action sent —", "The server's answer
to the action —"), `expect_screenshot` ("A snapshot doesn't exist at …", "… pixels (ratio … of all image pixels) are
different"); and the product-change findings (product_change.py) — the API's contract read for a 404/405
(`contract`), the page's aria snapshot for a reworded text (`screen`); and what moved under the test since its app's
last green run (what_changed.py, `changed`), which overrides the cause's verdict where causes.json's `moved` lets it.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[2]


@cache
def vocabulary() -> dict[str, Any]:
    """Core's causes.json — in a test home at scripts/report/, in the kit two folders up from packs/python."""
    for base in (ROOT, ROOT.parent.parent):
        file = base / "scripts" / "report" / "causes.json"
        if file.is_file():
            return json.loads(file.read_text(encoding="utf-8"))
    raise FileNotFoundError("scripts/report/causes.json — core's list of causes is missing from the test home")


def verdicts() -> list[str]:
    return list(vocabulary()["verdicts"])


def verdict_of(cause: str) -> str:
    return next(each["verdict"] for each in vocabulary()["causes"] if each["label"] == cause)


def _moved_of(cause: str) -> str | None:
    return next((each.get("moved") for each in vocabulary()["causes"] if each["label"] == cause), None)


@dataclass
class FailureFacts:
    message: str
    passed: bool = False
    known_bug: dict[str, Any] | None = None  # ticket, step, kind, since (str) and came_back (bool)
    step: str | None = None
    case_id: str | None = None
    page: str | None = None
    own_frame: str | None = None
    background: str | None = None
    session_ended: bool = False
    unproven: bool = False
    contract: dict[str, Any] | None = None
    screen: dict[str, Any] | None = None
    changed: dict[str, Any] | None = None


@dataclass
class Explained:
    verdict: str
    cause: str
    check_by_hand: str
    note: str | None = None


def _headline_of(message: str) -> str:
    return re.split(r"\n\s*(?:expect\(received\)|Expected:|- Expected\b|Received:)", message, maxsplit=1)[0]


def _line_of(message: str, label: str) -> str | None:
    return next((line for line in message.split("\n") if line.startswith(f"{label}:")), None)


def _step_of(facts: FailureFacts) -> str:
    if not facts.step:
        return "the test's last step"
    return f'step "{facts.step}" of {facts.case_id}' if facts.case_id else f'step "{facts.step}"'


def _where_to(facts: FailureFacts) -> str:
    request = _line_of(facts.message, "Request")
    opened = facts.page if facts.page and facts.page != "about:blank" else None
    return opened or (re.sub(r"^Request:\s*", "", request) if request else None) or "the app"


REFRESH = "Not a retest: the feature's plan needs a refresh — the run summary's last line says what to tell the agent."
UNSET = re.compile(r"\b([A-Z][A-Z0-9_]*) is not set in \.env\b")
# Python's own errors in the test's code (never Playwright's: its errors are Error and TimeoutError).
TEST_CODE = re.compile(
    r"^(TypeError|ReferenceError|RangeError|SyntaxError|AttributeError|NameError|UnboundLocalError|KeyError|IndexError|"
    r"ValueError|ZeroDivisionError|ImportError|ModuleNotFoundError|RecursionError|StopIteration|LookupError|NotImplementedError|"
    r"FileNotFoundError|JSONDecodeError|UnicodeDecodeError)\b|Cannot read propert(y|ies) of (undefined|null)|is not a function|is not defined",
    re.M,
)


@dataclass
class Rule:
    cause: str
    matches: Callable[[FailureFacts], bool]
    check_by_hand: Callable[[FailureFacts], str]


def _unset(f: FailureFacts) -> str:
    found = UNSET.search(f.message)
    name = found.group(1) if found else "its address"
    return (
        f"Nothing ran against the app: {name} is empty. On a machine — set it in .env (npm run env:prepare lists what is empty); in CI — a "
        "variable of that name (GitHub: Settings → Secrets and variables → Actions, and the workflow's env: block; GitLab: CI/CD variables)."
    )


def _api_moved(f: FailureFacts) -> str:
    c = f.contract or {}
    moved = f" — likely moved to {c.get('similar')}" if c.get("similar") else " and nothing like it — removed? Ask the team"
    return f"The API's contract ({c.get('docs')}) no longer lists {c.get('path')}{moved}. {REFRESH}"


def _not_found(f: FailureFacts) -> str:
    line = _line_of(f.message, "Element")
    element = re.sub(r"^Element:\s*", "", line) if line else "the element the step looks for"
    return f"Open {_where_to(f)}: is {element} there? Under another name or in another place → the test's locator needs updating. Not there → the screen changed: a bug, or a changed requirement — check the ticket."


def _request(f: FailureFacts) -> str:
    found = re.search(r"The request the action sent — (\S+ \S+)", f.message)
    request = found.group(1) if found else "the request the action sends"
    return f"Repeat {_step_of(f)} by hand with the browser's developer tools open (Network) and look at what the page sent in {request}. It holds what the case expects → the test's expectation or data is wrong; it does not → the screen sends the wrong data: a front-end bug — give the developers the request and the time of the run."


def _answer(f: FailureFacts) -> str:
    found = re.search(r"(?:The server's answer to the action — (?:[A-Z]+ )?|The page's request )(\S+)", f.message)
    endpoint = found.group(1) if found else "the request the action sends"
    return f"Repeat {_step_of(f)} by hand with the browser's developer tools open (Network) and look at the answer of {endpoint}. It holds what the case expects → the test's expectation or data is wrong; it does not → the server answered the action wrongly: a bug — give the developers the request and the time of the run."


RULES: list[Rule] = [
    Rule("setting missing", lambda f: bool(UNSET.search(f.message)), _unset),
    Rule("API changed", lambda f: bool(f.contract) and not (f.contract or {}).get("listed") and not f.unproven, _api_moved),
    Rule(
        "screen changed",
        lambda f: bool(f.screen) and not f.unproven,
        lambda f: f'The page shows "{(f.screen or {}).get("shown")}" where the test looks for "{(f.screen or {}).get("expected")}"'
        + (f" — the product's source changed it in {(f.screen or {}).get('commit')}" if (f.screen or {}).get("commit") else "")
        + f". {REFRESH}",
    ),
    Rule(
        "API changed",
        lambda f: "a field the tests read is missing or retyped" in f.message and not f.unproven,
        lambda f: f"The answer lost a field the tests read, or holds it as another type (the message names it): npm run api:types, then npm run typecheck names every place. {REFRESH}",
    ),
    Rule(
        "stand data",
        lambda f: bool(re.search(r"^Stand data:|stand data, see the plan", f.message, re.M)),
        lambda f: "Find on the stand what the message names (the plan's Data line says where it comes from). Gone or changed → restore it or change the lookup; still there → the lookup is wrong.",
    ),
    # Two navigations at once — a page opened while the app still moved elsewhere (a sign-out, a sign-in, a save that
    # opens a page): the test's timing, before any sign-in or stand reading of the same message.
    Rule(
        "test code",
        lambda f: bool(re.search(r"is interrupted by another navigation", f.message, re.I)),
        lambda f: "Not the stand: two navigations raced — the test went to a page while the app was still moving to another (a sign-out, a sign-in, a save that opens a page). Make the step wait for where the first one lands (its page or a sign of it), then go on.",
    ),
    Rule(
        "sign-in or access",
        lambda f: f.session_ended
        or bool(
            re.search(
                r'did not get signed in|was not signed in by|got no token from the token endpoint|not tried again — repeated wrong passwords|not tried again with the same login and password|login or password is wrong|left the sign-in form|"signed in when:" does not match|did not accept the session|Login step .* found nothing|has no rights for it|answered 40[13]\b',
                _headline_of(f.message),
            )
        ),
        lambda f: "Sign in once by hand as this test's account in a fresh browser — never retry a failing password: each wrong one counts toward a lock. Signed in but refused (403) → compare the account's rights with the case's role.",
    ),
    Rule(
        "stand unavailable",
        lambda f: bool(re.search(r'Could not reach|No answer within|The page did not open|net::ERR_|answered 50[234]\b|waiting for event "(response|request)"', _headline_of(f.message))),
        lambda f: f"Open {_where_to(f)} in a browser. It does not load → the stand is down or deploying: rerun later. It loads → rerun the test; failing again only here points at the test's wait.",
    ),
    Rule(
        "server error",
        lambda f: bool(re.search(r"answered 5\d\d\b", _headline_of(f.message))) or bool(re.search(r"^Server 5\d\d", f.background or "", re.M)),
        lambda f: f"Repeat {_step_of(f)} by hand and watch for an error. A server error (5xx) on a valid request is a bug — give the developers the request and the time of the run for the server log.",
    ),
    Rule(
        "cleanup",
        lambda f: bool(re.match(r"^Cleanup\b", f.step or "")),
        lambda f: "The test's own data may be left on the stand: npm run data:sweep removes AQA leftovers, or remove it by hand. Then look at why the removal failed.",
    ),
    Rule(
        "test code",
        lambda f: bool(TEST_CODE.search(f.message)),
        lambda f: f"Nothing in the app: the test's own code failed{f' ({f.own_frame})' if f.own_frame else ''}. Often a lookup came back empty without saying so — make it a stand-data check (expect_stand_data), or fix the test.",
    ),
    Rule(
        "screenshot without a baseline",
        lambda f: "A snapshot doesn't exist at" in f.message,
        lambda f: "The screenshot has no approved baseline yet (on this OS). Look at the actual image in the report: right → approve it (/implement <plan> Layer: visual · Approve baseline: yes; in CI, which runs Linux — GitHub: Actions → the workflow → Run workflow, baselines: missing; GitLab: the manual test:visual-baselines job); wrong → the screen or its masks.",
    ),
    Rule(
        "screenshot differs",
        lambda f: bool(re.search(r"pixels \(ratio [\d.]+ of all image pixels\) are different|Expected an image \d+px by \d+px, received", f.message)),
        lambda f: f"Compare the expected, actual and diff images of {_step_of(f)} in the report. An intended change of the screen → approve the new baseline (Layer: visual · Approve baseline: yes); otherwise the screen broke — a bug.",
    ),
    Rule(
        "out of time",
        lambda f: "ran out of time" in f.message,
        lambda f: f"The test ran out of time in {_step_of(f)}. Open the page by hand: slow there too → the stand; fast → the test waits for a sign that never comes.",
    ),
    Rule(
        "element not found",
        lambda f: bool(re.search(r"Could not .* the element|The element did not appear|not found on the page|strict mode violation|resolved to \d+ elements", f.message)),
        _not_found,
    ),
    Rule("request did not match", lambda f: bool(re.search(r"^The request the action sent —", f.message, re.M)), _request),
    Rule("answer did not match", lambda f: bool(re.search(r"^The server's answer to the action —|The page's request \S+ answered", f.message, re.M)), _answer),
]

CHECK_DID_NOT_MATCH = Rule(
    "check did not match",
    lambda f: True,
    lambda f: f"Do {_step_of(f)} by hand. The app shows what the run saw → a bug or a changed requirement (check the ticket); what the case expects → the test or its data.",
)


def _explained(cause: str, check_by_hand: str, note: str | None = None) -> Explained:
    return Explained(verdict_of(cause), cause, check_by_hand, note)


def explain_failure(facts: FailureFacts) -> Explained:
    """The first rule that matches names the cause; a failure no rule names is a check that did not match. A known
    bug counts only at its own step."""
    bug = facts.known_bug
    kind = (bug or {}).get("kind")
    filed = kind not in ("question", "not filed")
    if bug and facts.passed:
        what = f'The product may have changed while "{bug["ticket"]}" waited' if kind == "question" else f"{bug['ticket']} looks fixed" if filed else "The bug, never filed, looks fixed"
        tracker = f" once {bug['ticket']} is closed in the tracker (still open → the row stays: say it can be closed)" if filed else ""
        return _explained(
            "known bug looks fixed",
            f'{what}. Run the test once more, alone: green again → npm run known-bugs -- close moves its row to "## Closed" of specs/known-bugs.md{tracker}; red → the test no longer catches the bug: fix the test.',
        )
    if bug and bug.get("came_back") and facts.step == bug["step"]:
        again = "the bug is back — file it (on the user's yes)" if kind in ("question", "not filed") else f"reopen {bug['ticket']}"
        return _explained(
            "known bug came back",
            f'It passed in an earlier run, so the bug looked fixed; now it fails at step "{bug["step"]}" again. Do the step by hand: it fails → {again}; it works → the test or its data.',
        )
    if bug and facts.step == bug["step"]:
        since = f" since {bug['since']}" if bug.get("since") else ""
        if kind == "question":
            question = re.sub(r"^question:\s*", "", bug["ticket"], flags=re.I)
            waiting = f"Waiting for an answer{since} — {question}. The answer decides: a bug → its ticket in the row; as intended → the case and the test corrected, the row closed."
        elif kind == "not filed":
            waiting = f"A bug not filed yet{since}: its text is in the plan's change log — filed in the tracker only after the user's yes, then its ticket goes in the row."
        else:
            waiting = f"Nothing to do while {bug['ticket']} is open."
        after = " When this test passes, run it once more." if filed else ""
        return _explained("known bug", f'{waiting} It still fails at step "{bug["step"]}".{after}')
    rule = next((each for each in RULES if each.matches(facts)), CHECK_DID_NOT_MATCH)
    note = " ".join(part for part in (_bug_elsewhere(facts), _still_listed(facts), _not_green_yet(facts)) if part) or None
    if rule.cause == "element not found" and facts.unproven:
        return Explained(
            "Not a bug — the test needs fixing",
            rule.cause,
            f"A new or changed test — its locator is not proven on the stand yet: heal it (/heal). {rule.check_by_hand(facts)}",
            note,
        )
    return _moved_under(rule.cause, facts, note) or _explained(rule.cause, rule.check_by_hand(facts), note)


def _moved_under(cause: str, facts: FailureFacts, note: str | None) -> Explained | None:
    """The verdict from what moved under the test since its last green run, where the cause lets it (causes.json
    `moved`): the test changed → look at it first; the product changed where it failed → its ticket decides; a check
    with something searched and nothing found → no change there. Else the cause's own verdict stays."""
    moved = facts.changed
    kind = _moved_of(cause)
    if not moved or not kind:
        return None
    verdicts = vocabulary()["movedVerdicts"]
    # First: the change that explains it is not on the stand yet (merged after the build it serves) → a deploy, never a heal.
    older = moved.get("standOlder")
    if older:
        tickets = ", ".join(older.get("tickets") or [])
        what = f"The test changed for {tickets}" if older.get("by") == "test" else f"The product changed what {_step_of(facts)} checks in {tickets}"
        return Explained(
            verdicts["standOlder"],
            cause,
            f"{what}, merged after the build the stand serves (built {older.get('built')}). The stand has not got it: do not heal the test to what the stand shows now — redeploy the stand, then rerun.",
            note,
        )
    test = moved.get("test")
    if test:
        files = ", ".join(test.get("files") or [])
        how = f"is changed on this machine, not committed ({files})" if test.get("local") else f"changed in {test.get('commit')} ({files})"
        return Explained(
            verdicts["test"],
            cause,
            f"The test, its plan or what it uses {how} after the last green run ({moved.get('since')}). Read that change against the case first; the test right → the product is next (npm run product:changes).",
            note,
        )
    if kind == "product":
        return None
    product = moved.get("product")
    if product:
        ticket = product.get("ticket")
        return Explained(
            verdicts["product"],
            cause,
            f'{ticket or "A commit"} changed what {_step_of(facts)} checks: {product.get("repo")} {product.get("commit")} "{product.get("subject")}" '
            f'({", ".join(product.get("files") or [])}), found by {product.get("needle")}. Read {ticket or "the commit"}: '
            "the new behaviour is intended → refresh the feature's plan (the agent: heal); it is not → a bug (the agent writes it with the run's evidence).",
            note,
        )
    if kind == "check" and moved.get("searched"):
        return Explained(
            verdicts["nothingFound"],
            cause,
            f"Neither the test nor the product ({', '.join(moved.get('sources') or [])}) changed what {_step_of(facts)} checks since {moved.get('since')}. Repeat it by hand: the app shows what the run saw → a bug, or the stand runs another build than the product's source; it shows what the case expects → the stand's data at the run.",
            note,
        )
    return None


def _bug_elsewhere(facts: FailureFacts) -> str | None:
    bug = facts.known_bug
    return f'Known bug {bug["ticket"]} is at step "{bug["step"]}" — this failure is not it.' if bug else None


def _still_listed(facts: FailureFacts) -> str | None:
    listed = (facts.contract or {}).get("listed")
    if not listed:
        return None
    through_id = "{" in listed
    tail = " — the item asked for may be gone (stand data); if not," if through_id else " —"
    return f"The API's contract ({(facts.contract or {}).get('docs')}) still lists {listed}{tail} the server breaks its own contract."


def _not_green_yet(facts: FailureFacts) -> str | None:
    if not facts.unproven:
        return None
    lead = None
    if facts.screen:
        lead = f'the page shows "{facts.screen.get("shown")}" where the test looks for "{facts.screen.get("expected")}"'
    elif facts.contract and not facts.contract.get("listed"):
        similar = f" — it lists {facts.contract['similar']}" if facts.contract.get("similar") else ""
        lead = f"the API's contract ({facts.contract.get('docs')}) does not list {facts.contract.get('path')}{similar}"
    return f"A new or changed test, not green on the stand yet — so not read as a product change: {lead}." if lead else None
