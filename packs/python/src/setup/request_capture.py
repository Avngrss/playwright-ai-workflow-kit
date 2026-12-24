"""The requests a page sends and the answers it gets — for a test that checks what the page sent ("no create request on
invalid input", "the data was asked for the chosen period"), the `answer_to` fixture's listener, and a Page Object's
one network wait. The spec, or the app's helper in src/setup/<app>/, captures; a Page Object never listens to the
network except through `when_answered`."""

from __future__ import annotations

import re
from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit

if TYPE_CHECKING:
    from playwright.sync_api import Page, Request, Response

# How long a test waits for the server's answer to its action: apart from a click's limit, a test stand may answer a
# report in seconds. An answer later than SLOW_ANSWER_MS is listed under the run summary ("Slow answers", the page
# fixture) — the limit lets the test pass, the list keeps the stand's slowness in sight.
ANSWER_TIMEOUT_MS = 20_000
SLOW_ANSWER_MS = 5_000


def _is_id(part: str) -> bool:
    return bool(
        re.fullmatch(r"\d+", part)
        or re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", part, re.IGNORECASE)
        or (re.fullmatch(r"[0-9a-f]{12,}", part, re.IGNORECASE) and re.search(r"\d", part))
        or (re.fullmatch(r"[A-Za-z0-9_-]{20,}", part) and re.search(r"\d", part))
    )


def folded_path(path: str) -> str:
    """A request's place with its ids folded, so one endpoint is one row run after run (`GET /api/orders/{id}`): a
    segment of digits, a UUID, 12+ hex characters with a digit, or 20+ letters and digits with a digit."""
    return "/".join("{id}" if _is_id(part) else part for part in path.split("/"))


def _no_answer(what: list[str]) -> TimeoutError:
    """A wait that ran out names the requests it waited for, not only the milliseconds."""
    return TimeoutError(f"No answer within {ANSWER_TIMEOUT_MS // 1000} s to {', '.join(what)} — the stand did not answer, or the action sent no such request")


def _pending(waiting: list[Any], named: list[str]) -> list[str]:
    """The requests still unanswered — every one when the waits cannot say."""
    try:
        left = [name for name, each in zip(named, waiting) if not each.is_done()]
    except Exception:  # noqa: BLE001
        left = []
    return left or named


def capture_requests(page: Page, method: str, path_pattern: re.Pattern[str] | str) -> list[str]:
    """The URLs of matching requests the page sends from now on; the spec checks the returned list."""
    pattern = re.compile(path_pattern) if isinstance(path_pattern, str) else path_pattern
    urls: list[str] = []

    def seen(request: Request) -> None:
        if request.method == method.upper() and pattern.search(urlsplit(request.url).path):
            urls.append(request.url)

    page.on("request", seen)
    return urls


@dataclass(frozen=True)
class AwaitedRequest:
    """A request a test waits for: its method (any when None) and the end of its path, whatever its letter case."""

    path: str
    method: str | None = None


def _key(request: AwaitedRequest) -> str:
    return f"{(request.method or '').upper()} {request.path.lstrip('/').lower()}"


def _answering(request: AwaitedRequest) -> Callable[[Response], bool]:
    tail = "/" + request.path.lstrip("/").lower()
    return lambda response: (not request.method or response.request.method == request.method.upper()) and urlsplit(response.url).path.lower().endswith(tail)


def _nth(matches: Callable[[Response], bool], nth: int) -> Callable[[Response], bool]:
    seen = [0]

    def predicate(response: Response) -> bool:
        if not matches(response):
            return False
        seen[0] += 1
        return seen[0] == nth + 1

    return predicate


class HeldResponse:
    """The answer with its body read the moment it arrived: a large body may be dropped by the browser before the test
    reads it later. The rest of the answer is the page's own."""

    def __init__(self, response: Response) -> None:
        self._response = response
        try:
            self._body: bytes | None = response.body()
        except Exception:  # noqa: BLE001 — a redirect or an answer without a body
            self._body = None

    def body(self) -> bytes:
        return self._body if self._body is not None else self._response.body()

    def text(self) -> str:
        return self.body().decode("utf-8", errors="replace")

    def json(self) -> Any:
        import json

        return json.loads(self.text())

    def __getattr__(self, name: str) -> Any:
        return getattr(self._response, name)


def answers_of(page: Page, requests: list[AwaitedRequest], action: Callable[[], Any]) -> list[HeldResponse]:
    """Runs `action`, then the page's answers to `requests`, in their order — each matched by its method and the end of
    its path (a GET and a PUT to one address are told apart); one request named twice takes its first and its second
    answer. The `answer_to` fixture's listener: the answers it checks as the case's truth."""
    from playwright.sync_api import TimeoutError as PlaywrightTimeout

    named = [f"{request.method.upper() if request.method else 'a request to'} …/{request.path.lstrip('/')}" for request in requests]
    waiting: list[Any] = []
    acted = False
    try:
        with ExitStack() as stack:
            for index, request in enumerate(requests):
                nth = sum(1 for earlier in requests[:index] if _key(earlier) == _key(request))
                waiting.append(stack.enter_context(page.expect_response(_nth(_answering(request), nth), timeout=ANSWER_TIMEOUT_MS)))
            action()
            acted = True
    except PlaywrightTimeout as error:
        # The action's own time-out (a click) is its own failure; only a wait that ran out names the requests.
        if not acted:
            raise
        raise _no_answer(_pending(waiting, named)) from error
    return [HeldResponse(each.value) for each in waiting]


def when_answered(page: Page, paths: list[str], action: Callable[[], Any]) -> list[HeldResponse]:
    """Runs `action`, then waits for the server's answers to the requests whose path ends with each of `paths` — a Page
    Object's one network wait, when its screen gives no sign that new data arrived (figures change in place). It only
    waits: what the case takes as truth from an answer the spec takes through `answer_to`."""
    from playwright.sync_api import TimeoutError as PlaywrightTimeout

    named = [f"a request to …{'' if path.startswith('/') else '/'}{path}" for path in paths]
    waiting: list[Any] = []
    acted = False
    try:
        with ExitStack() as stack:
            for path in paths:
                waiting.append(stack.enter_context(page.expect_response(lambda response, path=path: urlsplit(response.url).path.endswith(path), timeout=ANSWER_TIMEOUT_MS)))
            action()
            acted = True
    except PlaywrightTimeout as error:
        # The action's own time-out (a click) is its own failure; only a wait that ran out names the requests.
        if not acted:
            raise
        raise _no_answer(_pending(waiting, named)) from error
    return [HeldResponse(each.value) for each in waiting]
