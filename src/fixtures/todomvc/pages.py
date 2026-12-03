"""todomvc's Page Objects — one fixture per page its tests open, built on `page` — and the list two tests start from."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass

import pytest
from playwright.sync_api import Page

from src.fixtures.test import step
from src.pages.todomvc.todo_list_page import TodoListPage


@dataclass(frozen=True)
class ListWithOneDone:
    """A list with one todo done and one still to do — the titles its tests expect."""

    done: str
    to_do: str


@pytest.fixture
def todo_list_page(page: Page) -> TodoListPage:
    return TodoListPage(page)


@pytest.fixture
def list_with_one_done(todo_list_page: TodoListPage) -> Iterator[ListWithOneDone]:
    """Added on the page the test's class fixture opened."""
    listed = ListWithOneDone(done="buy milk", to_do="walk the dog")
    with step(f'Setup: "{listed.done}" done, "{listed.to_do}" still to do'):
        todo_list_page.add_todos([listed.done, listed.to_do], completed=[listed.done])
    yield listed
