import pytest

from src.assertions.todomvc.todo_list import shown_todo_list
from src.fixtures.todomvc.pages import ListWithOneDone
from src.fixtures.todomvc.test import describe, step, test
from src.pages.todomvc.todo_list_page import TodoListPage


@describe("Todos — Todo list")
class TestTodoList:
    @pytest.fixture(autouse=True)
    def opened(self, todo_list_page: TodoListPage) -> None:
        todo_list_page.open()

    @test("A typed todo appears in the list and in the counter", tag=["@regression", "@smoke"])
    def test_typed_todo_appears(self, todo_list_page: TodoListPage) -> None:
        with step('Add the todo "buy milk" and verify the list and the counter'):
            todo_list_page.add("buy milk")
            assert todo_list_page.read() == shown_todo_list(["buy milk"], left=1), "The todo list"

    @test("A completed todo leaves the items-left counter", tag="@regression")
    def test_completed_todo_leaves_counter(self, todo_list_page: TodoListPage) -> None:
        with step('Setup: add "buy milk" and "walk the dog"'):
            todo_list_page.add_todos(["buy milk", "walk the dog"])
        with step('Complete "buy milk" and verify the counter'):
            todo_list_page.complete("buy milk")
            assert todo_list_page.read() == shown_todo_list(["buy milk", "walk the dog"], left=1, completed=["buy milk"]), "The todo list"

    @test("The Active and Completed filters show only their todos", tag="@regression")
    def test_filters(self, todo_list_page: TodoListPage, list_with_one_done: ListWithOneDone) -> None:
        with step("Open Active and verify only the active todo is listed"):
            todo_list_page.show_active()
            assert todo_list_page.read() == shown_todo_list([list_with_one_done.to_do], left=1), "The Active list"
        with step("Open Completed and verify only the completed todo is listed"):
            todo_list_page.show_completed()
            done = [list_with_one_done.done]
            assert todo_list_page.read() == shown_todo_list(done, left=1, completed=done), "The Completed list"

    @test("Clear completed removes only the completed todos", tag="@regression")
    def test_clear_completed(self, todo_list_page: TodoListPage, list_with_one_done: ListWithOneDone) -> None:
        with step("Clear completed and verify only the active todo is left"):
            todo_list_page.clear_completed()
            assert todo_list_page.read() == shown_todo_list([list_with_one_done.to_do], left=1), "The todo list"

    @test("A blank todo is not added", tag="@regression")
    def test_blank_todo(self, todo_list_page: TodoListPage) -> None:
        with step("Submit a todo made only of spaces and verify the list has no todos"):
            todo_list_page.submit("   ")
            assert todo_list_page.read() == shown_todo_list([], left=0), "The todo list"
