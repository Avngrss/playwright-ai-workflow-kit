"""The `answer_to` family's checks (the fixtures: src/fixtures/pages.py): does the action, takes the server's answer to
it and checks it — one line per gesture of a case:

    invitation = answer_to(invite_to(team), lambda: members.invite(email), has={"email": email})
    sales, returns = answers_to([sales_of(shop), returns_of(shop)], lambda: reports.open(shop), [{"check": totals_add_up}, {}])
    manager_answer_to = answer_to_on(manager_page)

The action is handed over, so the answer is listened for before the click; the Page Object method acts (and may wait
for its screen), it never takes this answer itself. Each part of what is expected is optional:

    status  the answer's status; 200 unless named
    sent    fields the request's body holds (as `matches_object`) — what the screen sent
    query   the request's query parameters — the period, the sort the page asked for
    has     fields the answer holds — the case's own data; a list answer takes a list (`contains([...])` for a part)
    check   an app's named rule over the answer (src/assertions/<app>/), for values only the stand knows; it returns what
            breaks it — a list, empty when it holds (or "none", or True) — and the call fails with it

A failed check says first whose it is — the action's request or the server's answer — the words the report reads its
cause from.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from typing import TYPE_CHECKING, Any, TypedDict
from urllib.parse import parse_qsl, urlsplit

from src.assertions.shared.http import AnswerPath, expect_answer
from src.assertions.shared.matching import mismatches
from src.setup.request_capture import AwaitedRequest, answers_of

if TYPE_CHECKING:
    from playwright.sync_api import Page

# The words a failed check of an action's answer opens with — the report reads its cause from them.
ANSWER_CHECK = "The server's answer to the action —"
# The words a failed check of what the action sent opens with — a front-end cause, not the server's.
SENT_CHECK = "The request the action sent —"


class Expected(TypedDict, total=False):
    status: int
    sent: dict[str, Any]
    query: dict[str, str]
    has: Any
    check: Callable[[Any], Any]


AnswerTarget = AnswerPath[Any] | str


def awaited(target: AnswerTarget) -> AwaitedRequest:
    """The client's `answer_path(…)`, or "POST api/…" / "api/…" (any method) written out."""
    if isinstance(target, AnswerPath):
        return AwaitedRequest(path=target.path, method=target.method)
    match = re.fullmatch(r"(?:([A-Z]+)\s+)?(.+)", target.strip())
    return AwaitedRequest(path=match.group(2) if match else target, method=match.group(1) if match else None)


def holds(found: Any) -> bool:
    """A rule holds when it returns nothing, True, "none" or an empty list — anything else is what breaks it."""
    return found is None or found is True or found == "none" or (isinstance(found, (list, tuple)) and len(found) == 0)


def _fail(words: str, label: str, broken: list[str]) -> None:
    raise AssertionError(f"{words} {label}\n" + "\n".join(f"  {line}" for line in broken))


def checked_answer(response: Any, expected: Expected | None = None) -> Any:
    """What the action sent first (a wrong request explains a wrong answer), then the answer's status, fields and rule.
    Returns the answer's body — read by its model when its `answer_path` names one."""
    expected = expected or {}
    request = response.request
    label = f"{request.method} {urlsplit(response.url).path}"
    if "sent" in expected:
        try:
            body = request.post_data_json
        except Exception:  # noqa: BLE001 — a body that is not JSON
            body = request.post_data
        broken = mismatches(body, expected["sent"])
        if broken:
            _fail(SENT_CHECK, label, broken)
    if "query" in expected:
        broken = mismatches(dict(parse_qsl(urlsplit(request.url).query)), expected["query"])
        if broken:
            _fail(SENT_CHECK, label, broken)
    raw, answer = expect_answer(response, expected.get("status", 200))
    if "has" in expected:
        broken = mismatches(raw, expected["has"])
        if broken:
            _fail(ANSWER_CHECK, label, broken)
    rule = expected.get("check")
    if rule is not None:
        try:
            found = rule(answer)
        except AssertionError as error:
            raise AssertionError(f"{ANSWER_CHECK} {label}\n{error}") from None
        if not holds(found):
            name = getattr(rule, "__name__", "") or "The rule"
            shown = found if isinstance(found, (list, tuple)) else [found]
            _fail(ANSWER_CHECK, label, [f"{name if name != '<lambda>' else 'The rule'} — what breaks it: {each}" for each in shown])
    return answer


def answers_to_actions(page: Page, targets: Sequence[AnswerTarget], action: Callable[[], Any], expected: Sequence[Expected | None] = ()) -> list[Any]:
    responses = answers_of(page, [awaited(target) for target in targets], action)
    return [checked_answer(response, expected[index] if index < len(expected) else None) for index, response in enumerate(responses)]


class AnswerTo:
    """`answer_to(target, action, *, status=…, sent=…, query=…, has=…, check=…)` on one page."""

    def __init__(self, page: Page) -> None:
        self.page = page

    def __call__(self, target: AnswerTarget, action: Callable[[], Any], **expected: Any) -> Any:
        return answers_to_actions(self.page, [target], action, [Expected(**expected)])[0]  # type: ignore[typeddict-item]


class AnswersTo:
    """`answers_to([target, …], action, [expected, …])` on one page."""

    def __init__(self, page: Page) -> None:
        self.page = page

    def __call__(self, targets: Sequence[AnswerTarget], action: Callable[[], Any], expected: Sequence[Expected | None] = ()) -> list[Any]:
        return answers_to_actions(self.page, targets, action, expected)
