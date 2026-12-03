"""todomvc's fixtures, for todomvc's UI tests only."""

from src.fixtures.todomvc.data import *  # noqa: F403
from src.fixtures.todomvc.pages import list_with_one_done, todo_list_page

__all__ = ["list_with_one_done", "todo_list_page"]
