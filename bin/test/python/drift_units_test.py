"""R7 drift guard, the Python reading: the shared cases of bin/test/fixtures/drift/ (readable.json — a raw error → the
readable text; causes.json — a failure's facts → its cause and verdict) against readable_error.py and failure_cause.py.
bin/test/drift.test.mjs runs the same cases against the TypeScript pack and compares what both wrote (AQA_DRIFT_OUT)."""

import base64
import json
import os
import re
from pathlib import Path

import pytest

from src.reporting.failure_cause import FailureFacts, explain_failure, verdict_of
from src.reporting.readable_error import readable_message

FIXTURES = Path(os.environ["AQA_DRIFT_FIXTURES"]) if os.environ.get("AQA_DRIFT_FIXTURES") else None
SNAKE = {"knownBug": "known_bug", "caseId": "case_id", "ownFrame": "own_frame", "sessionEnded": "session_ended"}
written: dict[str, dict] = {"readable": {}, "causes": {}}  # memo: what this run read, for the Node side to compare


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
        if "python" in case:
            facts["message"] = readable_message(case["python"])
        explained = explain_failure(FailureFacts(**facts))
        written["causes"][case["name"]] = {"cause": explained.cause, "verdict": explained.verdict, "checkByHand": explained.check_by_hand, "note": explained.note}
        assert explained.cause == case["cause"], case["name"]
        assert explained.verdict == case.get("verdict", verdict_of(case["cause"])), case["name"]
        assert not re.search(r"None", explained.check_by_hand), f"{case['name']}: {explained.check_by_hand}"


def teardown_module():
    out = os.environ.get("AQA_DRIFT_OUT")
    if out:
        Path(out).write_text(json.dumps(written, ensure_ascii=False, indent=1), encoding="utf-8")
