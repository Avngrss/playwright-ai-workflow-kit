"""What a spec imports, through its app's src/fixtures/<app>/test.py — the kit's grammar of a test:

    from src.fixtures.shop.test import case_links, describe, expect, step, test, use

    tms = case_links("checkout")

    @describe("Checkout", tag=["@regression"])
    @use(role="manager")
    class TestCheckout:
        @test("TC-101 · S2 · Total includes delivery", tag="@smoke", annotation=tms(101), lock="cart-contents")
        def test_total_includes_delivery(self, cart_page):
            with step("Pay and verify the total"):
                expect(cart_page.total, "Total shown").to_have_text("12.50")

Each decorator is ordinary pytest underneath: a tag is a marker (`@cross-browser` → `cross_browser`, so
`pytest -m "regression and not flaky"` works), the title, cases, locks and role are the markers `aqa_test`,
`aqa_describe` and `aqa_use` the kit's plugin reads, and the title is Allure's title, the tags its tag labels. `@test.skip("…")` /
`@test.fixme("…")` declare a test switched off: pytest still lists it, and skips it. The decorators hand back the
test function itself, so pytest names it by its first decorator's line, as the test list does.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from typing import Any, ClassVar, TypeVar

import pytest

from src.assertions.shared.poll import poll
from src.reporting.steps import step
from src.reporting.tags import tag_marks, tags_of
from src.reporting.tms import CaseLink, case_links, case_url, tms
from src.reporting.visual import expect_screenshot

__all__ = ["case_links", "case_url", "describe", "describe_tags", "expect", "expect_screenshot", "poll", "skip_if", "step", "test", "tms", "use"]


def skip_if(condition: object, reason: str) -> None:
    """Skips the running test when `condition` holds — always with the reason the report shows."""
    if not reason.strip():
        raise ValueError("skip_if needs a reason: the report shows why the test did not run")
    if condition:
        pytest.skip(reason)

Target = TypeVar("Target")
Texts = str | Sequence[str] | None


def _texts(value: Texts) -> list[str]:
    if value is None:
        return []
    return [value] if isinstance(value, str) else list(value)


def _apply(target: Target, marks: Sequence[pytest.MarkDecorator]) -> Target:
    marked: Any = target
    for mark in marks:
        marked = mark(marked)
    return marked


# A class, not a function: pytest collects module-level functions named test…, never a lower-case class.
class test:  # noqa: N801 — the grammar's word
    """`@test("TC-101 · Title", tag="@smoke", annotation=tms(101), lock="cart-contents")` on a `def test_…`."""

    declared: ClassVar[str | None] = None
    skip: ClassVar[type[test]]
    fixme: ClassVar[type[test]]

    def __init__(
        self,
        title: str,
        *,
        tag: Texts = None,
        annotation: CaseLink | Sequence[CaseLink] | None = None,
        lock: Texts = None,
        reason: str | None = None,
    ) -> None:
        self.title = title
        self.tags = tags_of(tag)
        self.cases = [annotation] if isinstance(annotation, CaseLink) else list(annotation or [])
        self.locks = _texts(lock)
        self.reason = reason

    def __call__(self, function: Callable[..., Any]) -> Callable[..., Any]:
        marks = [
            pytest.mark.aqa_test(title=self.title, tags=self.tags, cases=self.cases, locks=self.locks, declared=self.declared),
            *tag_marks(self.tags),
        ]
        # allure-pytest's title (what @allure.title sets).
        function.__allure_display_name__ = self.title  # type: ignore[attr-defined]
        if self.declared:
            marks.append(pytest.mark.skip(reason=self.reason or f"declared {self.declared}"))
        return _apply(function, marks)


class _Skip(test):
    declared = "skip"


class _Fixme(test):
    declared = "fixme"


test.skip = _Skip
test.fixme = _Fixme


def describe(title: str, *, tag: Texts = None, lock: Texts = None, mode: str | None = None) -> Callable[[Target], Target]:
    """`@describe("Checkout", tag=["@regression"])` on a test class: its tags and locks go to every test in it."""
    tags = tags_of(tag)

    def apply(target: Target) -> Target:
        return _apply(target, [pytest.mark.aqa_describe(title=title, tags=tags, locks=_texts(lock), mode=mode), *tag_marks(tags)])

    return apply


def describe_tags(*tags: str) -> list[pytest.MarkDecorator]:
    """Tags for every test of a module: `pytestmark = describe_tags("@regression")`."""
    given = tags_of(list(tags))
    return [pytest.mark.aqa_describe(title=None, tags=given, locks=[], mode=None), *tag_marks(given)]


def use(*, role: str | None = None, session: str | None = None) -> Callable[[Target], Target]:
    """`@use(role="manager")` / `@use(session="signed-out")` on a test or a test class."""

    def apply(target: Target) -> Target:
        return _apply(target, [pytest.mark.aqa_use(role=role, session=session)])

    return apply


def expect(target: Any, message: str | None = None) -> Any:
    """Playwright's expect for a page, a locator or an API response, with the check's name: `expect(total, "Total shown")`."""
    from playwright.sync_api import expect as playwright_expect

    return playwright_expect(target, message)
