"""R7 drift guard, the Python reading: the shared cases of bin/test/fixtures/drift/ (readable.json — a raw error → the
readable text; causes.json — a failure's facts → its cause and verdict; needles.json — what core searches; summary.json
— a run's tests → its summary) against readable_error.py, failure_cause.py, what_changed.py and run_summary.py.
bin/test/drift.test.mjs runs the same cases against the TypeScript pack and compares what both wrote (AQA_DRIFT_OUT)."""

import base64
import json
import os
import re
from datetime import datetime
from pathlib import Path

import pytest

from src.reporting.failure_cause import FailureFacts, explain_failure, verdict_of
from src.reporting.readable_error import readable_message
from src.reporting.run_summary import after_second_pass, from_home, rendered, rerun_causes, run_summary, second_pass_max
from src.setup.request_capture import folded_path
from src.reporting.what_changed import needles_of
from src.setup.known_bugs import known_bugs_in, waiting_for

FIXTURES = Path(os.environ["AQA_DRIFT_FIXTURES"]) if os.environ.get("AQA_DRIFT_FIXTURES") else None
SNAKE = {"knownBug": "known_bug", "caseId": "case_id", "ownFrame": "own_frame", "sessionEnded": "session_ended"}
written: dict[str, dict] = {"readable": {}, "causes": {}, "needles": {}, "summaries": {}, "knownBugs": {}, "folded": {}}  # memo: what this run read, for the Node side to compare


def _b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


# The same made-up token as drift.test.mjs builds: the case files hold only {{made-up-jwt}} (no token-shaped string in
# the repository for secret scanners).
MADE_UP_JWT = ".".join([_b64(json.dumps({"alg": "HS256"}, separators=(",", ":"))), _b64(json.dumps({"sub": "manager"}, separators=(",", ":"))), _b64("signature-here")])


def _cases(name: str) -> list[dict]:
    if FIXTURES is None or not FIXTURES.is_dir():
        pytest.skip("AQA_DRIFT_FIXTURES is not set: run through bin/test/drift.test.mjs")
    text = (FIXTURES / name).read_text(encoding="utf-8").replace("{{made-up-jwt}}", MADE_UP_JWT)
    return json.loads(text)["cases"]


def _spelled(text: str, case: dict) -> str:
    for placeholder, spelled in (case.get("locators") or {}).items():
        text = text.replace(placeholder, spelled["python"])
    return text


def test_a_raw_error_reads_as_the_typescript_pack_reads_it():
    for case in _cases("readable.json"):
        got = readable_message(case["python"])
        written["readable"][case["name"]] = got
        assert got == _spelled(case["readable"], case), case["name"]


def test_a_failure_gets_the_typescript_pack_cause_and_verdict():
    for case in _cases("causes.json"):
        facts = {SNAKE.get(key, key): value for key, value in (case.get("facts") or {}).items()}
        if facts.get("known_bug"):
            facts["known_bug"] = {("came_back" if key == "cameBack" else key): value for key, value in facts["known_bug"].items()}
        if "python" in case:
            facts["message"] = readable_message(case["python"])
        explained = explain_failure(FailureFacts(**facts))
        written["causes"][case["name"]] = {"cause": explained.cause, "verdict": explained.verdict, "checkByHand": explained.check_by_hand, "note": explained.note}
        assert explained.cause == case["cause"], case["name"]
        assert explained.verdict == case.get("verdict", verdict_of(case["cause"])), case["name"]
        assert not re.search(r"\bNone\b", explained.check_by_hand), f"{case['name']}: {explained.check_by_hand}"


def test_a_failure_names_the_typescript_pack_needles():
    for case in [*_cases("needles.json"), *_cases("readable.json")]:
        got = needles_of(readable_message(case["python"]), case["python"])
        written["needles"][case["name"]] = got
        if "needles" in case:
            assert got == case["needles"], case["name"]


def test_known_bugs_read_as_the_typescript_pack_reads_them():
    for case in _cases("known-bugs.json"):
        now = datetime.fromisoformat(case["now"].replace("Z", "+00:00")).timestamp()
        got = [{**{key: bug.as_dict()[key] for key in ("test", "layer", "ticket", "kind", "step", "since", "url")}, "waiting": waiting_for(bug.as_dict(), now)} for bug in known_bugs_in("\n".join(case["text"]))]
        written["knownBugs"][case["name"]] = got
        assert got == case["rows"], case["name"]


CHECK = {"file": "tests/ui/shop/orders/cart/cart.ui.spec.ts", "project": "ui:shop", "app": "shop", "outcome": "unexpected", "verdict": "Not explained by the run — the agent decides", "cause": "check did not match", "step": "Check"}
ENTRY_KEYS = {"checkByHand": "check_by_hand"}


def _tests_of(case: dict) -> list[dict]:
    """The case's tests, `checks` failing checks added (drift.test.mjs adds the same)."""
    return [*case["entries"], *({**CHECK, "id": f"check-{i}", "title": f"Check {i + 1}", "line": 200 + i} for i in range(case.get("checks") or 0))]


def _entry(home: Path, test: dict) -> dict:
    entry = {ENTRY_KEYS.get(key, key): value for key, value in test.items()}
    entry["file"] = str(Path(home, test["file"]))
    entry["leftover"] = bool(test.get("leftover"))
    return entry


def test_a_run_sums_up_as_the_typescript_pack_sums_it_up():
    if FIXTURES is None or not os.environ.get("AQA_DRIFT_HOME"):
        pytest.skip("AQA_DRIFT_HOME is not set: run through bin/test/drift.test.mjs")
    home = Path(os.environ["AQA_DRIFT_HOME"])
    every = json.loads((FIXTURES / "summary.json").read_text(encoding="utf-8"))
    now = datetime.fromisoformat(every["finishedAt"].replace("Z", "+00:00"))
    for each in every["folded"]:
        written["folded"][each["path"]] = folded_path(each["path"])
    for case in every["cases"]:
        tests = _tests_of(case)
        data = run_summary([_entry(home, t) for t in tests], every["startedAt"], home, bool(case.get("runner")), case.get("product"), now)
        if case.get("again") or case.get("againFails"):
            # The second pass's choice (scripts/run-tests.mjs secondPassOf): a cause a second try can tell apart, not the
            # smoke, the first secondPassMax.
            red = [t for t in data["tests"] if t["outcome"] == "unexpected" and t.get("cause") in rerun_causes() and not from_home(home, t["file"]).startswith("tests/smoke/")]
            rerun = [t["id"] for t in red[: second_pass_max()]]
            again = [t for t in tests if t["id"] in rerun] if case.get("againFails") else case["again"]
            data = after_second_pass({**data, "secondPass": rerun}, [_entry(home, t) for t in again], home, case.get("product"), now)
        _, markdown = rendered(data, home)
        written["summaries"][case["name"]] = {"markdown": markdown, "data": data}


def teardown_module():
    out = os.environ.get("AQA_DRIFT_OUT")
    if out:
        Path(out).write_text(json.dumps(written, ensure_ascii=False, indent=1), encoding="utf-8")
