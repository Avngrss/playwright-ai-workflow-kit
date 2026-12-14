"""Reading an action's answer (answer_to) and a call's (answer_of), where a slip reads a wrong answer as right or names
the wrong cause: what the action sent, the status, the fields the case holds, a rule, a model's missing field."""

import json
from dataclasses import dataclass, field
from typing import Any

import pytest
from pydantic import BaseModel

from src.assertions.shared.answers import ANSWER_CHECK, SENT_CHECK, awaited, checked_answer
from src.assertions.shared.http import answer_of, answer_path, json as with_model
from src.assertions.shared.matching import any_of, contains, mismatches
from src.reporting.failure_cause import FailureFacts, explain_failure
from src.reporting.readable_error import readable_message


@dataclass
class FakeRequest:
    method: str
    url: str
    post_data_json: Any = None
    post_data: str | None = None


@dataclass
class FakeResponse:
    status: int
    url: str
    body: Any
    request: FakeRequest
    headers: dict[str, str] = field(default_factory=dict)

    def text(self) -> str:
        return "" if self.body is None else json.dumps(self.body)


@dataclass
class FakeCall:
    """A client's response (APIResponse): no request of its own."""

    status: int
    url: str
    body: Any
    headers: dict[str, str] = field(default_factory=dict)

    def text(self) -> str:
        return json.dumps(self.body)


class Invitation(BaseModel):
    id: int
    email: str


def _invite(status=201, body=None, sent=None):
    request = FakeRequest("POST", "https://shop.test/api/teams/4/invitations?source=members", post_data_json=sent or {"email": "a@shop.test", "role": "member"})
    return FakeResponse(status, request.url, {"id": 7, "email": "a@shop.test"} if body is None else body, request)


def _cause(error: BaseException) -> str:
    return explain_failure(FailureFacts(message=readable_message(f"AssertionError: {error}"))).cause


def test_the_matcher_takes_the_fields_named_a_list_whole_and_part_of_a_list_by_contains():
    answer = {"id": 7, "items": [{"sku": "A", "qty": 1}, {"sku": "B", "qty": 2}], "paid": True}
    assert mismatches(answer, {"items": contains([{"sku": "B"}]), "id": any_of(int)}) == []
    assert mismatches(answer, {"items": [{"sku": "A"}]}) == ["items: expected 1 items, received 2"]
    assert mismatches(answer, {"paid": 1}) == ["paid: expected 1, received true"], "True is not 1"
    assert mismatches(answer, {"total": 12}) == ["total: missing (expected 12)"]


def test_an_action_answered_as_the_case_says_returns_its_body_read_by_its_model():
    answer_path("POST", "api/teams/4/invitations", Invitation)
    invitation = checked_answer(_invite(), {"status": 201, "sent": {"email": "a@shop.test"}, "query": {"source": "members"}, "has": {"email": "a@shop.test"}})
    assert invitation == Invitation(id=7, email="a@shop.test")
    assert awaited("POST api/teams/4/invitations").method == "POST" and awaited("api/orders").method is None


def test_what_the_action_sent_is_checked_first_and_reads_as_the_front_ends_cause():
    with pytest.raises(AssertionError) as wrong:
        checked_answer(_invite(sent={"email": "a@shop.test", "role": "admin"}), {"status": 201, "sent": {"role": "member"}})
    assert str(wrong.value).startswith(f"{SENT_CHECK} POST /api/teams/4/invitations")
    assert _cause(wrong.value) == "request did not match"


def test_a_wrong_status_or_field_reads_as_the_servers_answer():
    with pytest.raises(AssertionError) as status:
        checked_answer(_invite(status=409), {"status": 201})
    assert "The page's request /api/teams/4/invitations answered 409 instead of 201" in str(status.value)
    assert _cause(status.value) == "answer did not match"
    with pytest.raises(AssertionError) as fields:
        checked_answer(_invite(), {"status": 201, "has": {"email": "b@shop.test"}})
    assert str(fields.value).startswith(ANSWER_CHECK) and _cause(fields.value) == "answer did not match"


def test_a_rule_returns_what_breaks_it_and_fails_with_it():
    def seat_left(answer: Invitation) -> list[str]:
        return [] if answer.id < 5 else [f"invitation {answer.id} over the seat limit"]

    with pytest.raises(AssertionError, match="seat_left — what breaks it: invitation 7 over the seat limit"):
        checked_answer(_invite(), {"status": 201, "check": seat_left})
    assert checked_answer(_invite(), {"status": 201, "check": lambda _answer: "none"}) is not None


def test_a_field_the_tests_read_missing_from_the_answer_reads_as_the_api_changing():
    with pytest.raises(AssertionError) as missing:
        answer_of(with_model(FakeCall(200, "https://api.shop.test/api/invitations/7", {"id": 7}), Invitation))
    assert "a field the tests read is missing or retyped:\n  email: missing" in str(missing.value)
    assert _cause(missing.value) == "API changed"


def test_an_answer_read_without_judging_names_who_answered_what():
    answer = answer_of(FakeCall(401, "https://api.shop.test/api/orders", {"error": "expired"}, {"www-authenticate": 'Bearer error="invalid_token"'}))
    assert answer.status == 401 and answer.body == {"error": "expired"}
    assert answer.says.startswith('/api/orders answered 401 — the API did not accept the session (Bearer error="invalid_token")')


class _Wait:
    """page.expect_response as a context manager whose answer never comes: its exit times out, unless the action failed."""

    def __init__(self, timeout: float) -> None:
        self.timeout = timeout

    def __enter__(self) -> "_Wait":
        return self

    def __exit__(self, _type: Any, error: Any, _trace: Any) -> None:
        from playwright.sync_api import TimeoutError as PlaywrightTimeout

        # As Playwright's own: an error in flight cancels the wait, which then raises nothing of its own.
        if error:
            return
        raise PlaywrightTimeout(f"Timeout {self.timeout}ms exceeded while waiting for event \"response\"")

    def is_done(self) -> bool:
        return False


class _SilentPage:
    def __init__(self) -> None:
        self.timeouts: list[float] = []

    def expect_response(self, _predicate: Any, timeout: float) -> _Wait:
        self.timeouts.append(timeout)
        return _Wait(timeout)


def test_an_answer_waits_20_s_and_a_missing_one_names_its_request_a_clicks_own_time_out_stays_its_own():
    from playwright.sync_api import TimeoutError as PlaywrightTimeout

    from src.setup.request_capture import ANSWER_TIMEOUT_MS, AwaitedRequest, answers_of, when_answered

    page = _SilentPage()
    with pytest.raises(TimeoutError, match=r"No answer within 20 s to GET …/api/orders — the stand did not answer"):
        answers_of(page, [AwaitedRequest("/api/orders", "get")], lambda: None)
    with pytest.raises(TimeoutError, match=r"No answer within 20 s to a request to …/api/report"):
        when_answered(page, ["api/report"], lambda: None)
    assert page.timeouts == [ANSWER_TIMEOUT_MS, ANSWER_TIMEOUT_MS] == [20_000, 20_000]

    def click_times_out() -> None:
        raise PlaywrightTimeout("Timeout 10000ms exceeded. waiting for locator('Save')")

    with pytest.raises(PlaywrightTimeout, match="waiting for locator"):
        answers_of(_SilentPage(), [AwaitedRequest("/api/orders")], click_times_out)
