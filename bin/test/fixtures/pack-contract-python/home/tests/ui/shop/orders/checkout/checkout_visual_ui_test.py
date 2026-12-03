from src.fixtures.shop.test import describe, step, test

SIZE = "small"


@describe("Checkout look (UI)", tag="@regression")
class TestCheckoutLook:
    @test("The cart as it looks", tag="@visual")
    def test_cart_look(self, page):
        with step(f"Open the {SIZE} cart"):
            page.goto("/cart")
