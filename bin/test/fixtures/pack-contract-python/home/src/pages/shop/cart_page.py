from typing import Any


class CartPage:
    def __init__(self, page: Any) -> None:
        self.lines = page.get_by_test_id("lines")

    def read_lines(self) -> list[str]:
        return self.lines.all_inner_texts()
