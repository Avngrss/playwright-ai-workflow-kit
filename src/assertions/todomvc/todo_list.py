"""The todo list as the screen shows it."""

from __future__ import annotations

from src.pages.todomvc.todo_list_page import TodoList


def shown_todo_list(todos: list[str], left: int, completed: list[str] | None = None) -> TodoList:
    """The titles listed, the completed ones among them, and the counter ("1 item left", "" with no todos)."""
    counter = "1 item left" if left == 1 else f"{left} items left"
    return TodoList(todos=todos, completed=completed or [], left="" if not todos and left == 0 else counter)
