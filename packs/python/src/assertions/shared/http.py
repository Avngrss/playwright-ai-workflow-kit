"""What a request answered, read for the check the test's step makes itself:

    answer = answer_of(orders.create(order))
    assert answer.status == 201, answer.says
    assert answer.body.total == 90, "Order total"

A client's call declares the body it reads with a pydantic model (zod's role in the TypeScript pack):
`def orders(self) -> JsonResponse[list[Order]]: return json(self.api.get("orders"), list[Order])`; a request the page
sends is declared beside the calls with `answer_path("POST", f"api/teams/{id}/invitations", Invitation)` — what the
`answer_to` fixture waits for. A success answer is read by its model: a field the tests read that is missing or retyped
stops the test, named. A model holds only the fields the tests read (a field the answer adds passes) — the TypeScript
pack's `fieldsOf`; `npm run api:types` writes the contract's models it is checked against.
"""

from __future__ import annotations

import json as json_module
from dataclasses import dataclass, field
from typing import Any, Generic, TypeVar, cast
from urllib.parse import urlsplit

T = TypeVar("T")


class JsonResponse(Generic[T]):
    """A client's response with the model of its JSON body; everything else is the response's own."""

    def __init__(self, response: Any, schema: Any = None) -> None:
        self.response = response
        self.schema = schema

    def __getattr__(self, name: str) -> Any:
        return getattr(self.response, name)


def json(response: Any, schema: type[T] | Any = None) -> JsonResponse[T]:
    """A client's call with the model of its answer: `json(self.api.get("api/orders"), list[Order])`."""
    return JsonResponse(response, schema)


@dataclass(frozen=True)
class AnswerPath(Generic[T]):
    """A request the page sends — its method and the end of its path, whatever its letter case — with the model of
    its answer: what `answer_to` waits for. The app's API client declares it, so a spec names neither."""

    method: str
    path: str
    schema: Any = field(default=None, compare=False)


_answer_schemas: dict[str, Any] = {}  # memo: each answer path's model, as its client declares it


def _answer_key(method: str, path: str) -> str:
    return f"{method.upper()} /{path.lstrip('/').lower()}"


def answer_path(method: str, path: str, schema: type[T] | Any = None) -> AnswerPath[T]:
    """`answer_path("POST", "api/teams/42/invitations", Invitation)`."""
    if schema is not None:
        _answer_schemas[_answer_key(method, path)] = schema
    return AnswerPath(method.upper(), path, schema)


def _answer_schema_of(response: Any) -> Any:
    """The model of a page's answer: the longest declared path its request's path ends with, same method."""
    method = response.request.method.upper()
    address = urlsplit(response.url).path.lower()
    keys = [key for key in _answer_schemas if key.startswith(f"{method} ") and address.endswith(key[len(method) + 1 :])]
    return _answer_schemas[max(keys, key=len)] if keys else None


def _field_path(location: tuple[Any, ...]) -> str:
    text = "".join(f"[{part}]" if isinstance(part, int) else f"{'.' if index else ''}{part}" for index, part in enumerate(location))
    return text or "the body"


def read_fields(body: Any, schema: Any, who: str) -> Any:
    """The answer read by its model; a field the tests read missing or retyped is a readable error naming it."""
    if schema is None:
        return body
    from pydantic import TypeAdapter, ValidationError

    try:
        return TypeAdapter(schema).validate_python(body)
    except ValidationError as error:
        lines = []
        for issue in error.errors()[:5]:
            said = "missing" if issue["type"] == "missing" else str(issue["msg"])
            lines.append(f"  {_field_path(tuple(issue['loc']))}: {said}")
        raise AssertionError(
            f"{who} answered, but a field the tests read is missing or retyped:\n" + "\n".join(lines) + "\nIf the API changed: npm run api:types, then npm run typecheck names every place to update."
        ) from None


@dataclass(frozen=True)
class Answer(Generic[T]):
    """`status`; `body` — the parsed answer (by its model when the call has one; None when empty or not JSON);
    `says` — which endpoint answered what, with the body and, for a 401/403, whether the session or the rights are the
    problem: the message of the test's own check; `text` — the body as it came ("" only for an empty one:
    `assert answer.text == "", answer.says` tells "no body" from a refusal with a text or an HTML page)."""

    status: int
    body: T
    says: str
    text: str = ""


def sign_in_hint(status: int, headers: dict[str, str], expected: int | None = None) -> str:
    """An unexpected 401/403 says whether the session or the rights are the problem, with the server's reason."""
    if status == expected:
        return ""
    reason = headers.get("www-authenticate")
    if status == 401:
        return f" — the API did not accept the session{f' ({reason})' if reason else ''}: check the login setup (specs/project-map.md §Auth)"
    if status == 403:
        return " — the session is accepted, but this user has no rights for it"
    return ""


def _is_page_answer(response: Any) -> bool:
    return hasattr(response, "request")


def _shown(text: str) -> str:
    return f"{text[:300]} …" if len(text) > 300 else text or "(empty)"


def answer_of(response: JsonResponse[T] | Any) -> Answer[T]:
    """Reads an answer — a client's call or the page's (`when_answered` returns it) — without judging it."""
    schema = response.schema if isinstance(response, JsonResponse) else None
    res = response.response if isinstance(response, JsonResponse) else response
    text = res.text()
    page = _is_page_answer(res)
    # The failure causes read this shape: "The page's request /path answered 400".
    who = "The page's request " if page else ""
    endpoint = urlsplit(res.url).path
    try:
        body: Any = json_module.loads(text) if text else None
    except ValueError:
        body = None  # not JSON: a file or a plain text — the status is what the test checks
    status = res.status
    if status < 300 and body is not None:
        model = _answer_schema_of(res) if page else schema
        body = read_fields(body, model, f"{who}{res.request.method} {endpoint}" if page else endpoint)
    return Answer(status, cast(T, body), f"{who}{endpoint} answered {status}{sign_in_hint(status, dict(res.headers))}\nResponse: {_shown(text)}", text)


def expect_answer(response: Any, status: int = 200) -> tuple[Any, Any]:
    """The page's answer to an action (answer_to): its status as expected, else a readable failure; (the raw JSON body,
    the body read by its model)."""
    text = response.text()
    endpoint = urlsplit(response.url).path
    if response.status != status:
        hint = sign_in_hint(response.status, dict(response.headers), status)
        raise AssertionError(f"The page's request {endpoint} answered {response.status} instead of {status}{hint}\nResponse: {_shown(text)}")
    raw = json_module.loads(text) if text else None
    model = _answer_schema_of(response) if status < 300 else None
    return raw, read_fields(raw, model, f"The page's request {response.request.method} {endpoint}") if raw is not None else raw
