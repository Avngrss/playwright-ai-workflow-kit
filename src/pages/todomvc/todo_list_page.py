"""The TodoMVC page: the new-todo field, the list with its counter, the filters and Clear completed."""

from __future__ import annotations

from dataclasses import dataclass, field

from playwright.sync_api import Page

from src.setup.app_wide import app_ready


@dataclass
class TodoList:
    """The list as shown: its titles in order, the completed ones, and the counter's text ("" with no todos)."""

    todos: list[str]
    completed: list[str] = field(default_factory=list)
    left: str = ""


class TodoListPage:
    def __init__(self, page: Page) -> None:
        self.page = page
        self.new_todo = page.get_by_placeholder("What needs to be done?")
        self.todos = page.get_by_test_id("todo-item")
        self.todo_titles = page.get_by_test_id("todo-title")
        self.completed_todos = self.todos.filter(has=page.get_by_role("checkbox", checked=True))
        self.counter = page.get_by_test_id("todo-count")
        self.active_filter = page.get_by_role("link", name="Active")
        self.completed_filter = page.get_by_role("link", name="Completed")
        self.selected_filter = page.locator(".filters a.selected")
        self.clear_completed_button = page.get_by_role("button", name="Clear completed")

    def open(self) -> None:
        """The app lives under a path (`/todomvc/`), so the page opens relative to the address, not the host's root."""
        self.page.goto("./")
        app_ready(self.page)
        # The field is shown with an empty list and with todos alike — content or empty state.
        self.new_todo.wait_for()

    def add(self, title: str) -> None:
        self.new_todo.fill(title)
        self.new_todo.press("Enter")
        self.todos.filter(has_text=title).first.wait_for()

    def add_todos(self, titles: list[str], completed: list[str] | None = None) -> None:
        """Adds the todos in order and completes the ones named — the list several cases start from."""
        for title in titles:
            self.add(title)
        for title in completed or []:
            self.complete(title)

    def submit(self, text: str) -> None:
        """Submits the text as it is — for an entry the app is expected to refuse."""
        self.new_todo.fill(text)
        self.new_todo.press("Enter")

    def complete(self, title: str) -> None:
        self.todos.filter(has_text=title).get_by_role("checkbox").check()
        self.completed_todos.filter(has_text=title).wait_for()

    def show_active(self) -> None:
        """The address changes before the list does — the action ends when the filter is shown selected, the list with it."""
        self.active_filter.click()
        self.selected_filter.filter(has_text="Active").wait_for()

    def show_completed(self) -> None:
        self.completed_filter.click()
        self.selected_filter.filter(has_text="Completed").wait_for()

    def clear_completed(self) -> None:
        self.clear_completed_button.click()
        self.clear_completed_button.wait_for(state="hidden")

    def read(self) -> TodoList:
        return TodoList(
            todos=self.todo_titles.all_text_contents(),
            completed=self.completed_todos.get_by_test_id("todo-title").all_text_contents(),
            left=(self.counter.text_content() or "") if self.counter.is_visible() else "",
        )
