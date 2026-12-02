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
    with ExitStack() as stack:
        waiting = []
        for index, request in enumerate(requests):
            nth = sum(1 for earlier in requests[:index] if _key(earlier) == _key(request))
            waiting.append(stack.enter_context(page.expect_response(_nth(_answering(request), nth))))
        action()
    return [HeldResponse(each.value) for each in waiting]


def when_answered(page: Page, paths: list[str], action: Callable[[], Any]) -> list[HeldResponse]:
    """Runs `action`, then waits for the server's answers to the requests whose path ends with each of `paths` — a Page
    Object's one network wait, when its screen gives no sign that new data arrived (figures change in place). It only
    waits: what the case takes as truth from an answer the spec takes through `answer_to`."""
    with ExitStack() as stack:
        waiting = [stack.enter_context(page.expect_response(lambda response, path=path: urlsplit(response.url).path.endswith(path))) for path in paths]
        action()
    return [HeldResponse(each.value) for each in waiting]
