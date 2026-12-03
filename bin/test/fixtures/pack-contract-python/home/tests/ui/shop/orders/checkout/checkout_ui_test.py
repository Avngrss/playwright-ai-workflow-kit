from src.fixtures.shop.test import case_links, case_url, describe, expect, step, test, use
from src.pages.shop.cart_page import CartPage

tms = case_links("checkout")
CASE_FOLDER = "https://tms.example.com/cases"
CASE_ID = 105
CART = "small"


@describe("Checkout (UI)", tag=["@regression"])
@use(role="manager")
class TestCheckout:
    @test("TC-101 · S2 · total includes delivery", tag="@smoke", annotation=tms(101), lock="cart-contents")
    def test_total_includes_delivery(self, page):
        with step("Setup: a cart with two items"):
            page.goto("/cart")
        with step("Pay and verify the total"):
            with step("Pay"):
                page.get_by_role("button", name="Pay").click()
            # expect(this comment) is no check
            expect(page.get_by_test_id("total"), "Total shown").to_have_text(
                "12.50",
            )
            assert CartPage(page).read_lines() == ["Tea"], "Order lines shown"

    @test("TC-102 · the parent's order", annotation=[tms("TC-102"), case_url("https://tms.example.com/cases/103")])
    def test_parents_order(self, page):
        with step("Open the order"):
            page.goto("/orders/1")
        assert page.title() != "", "Page title"

    # flaky: the stand drops the session at midnight — plan note 4
    @test("TC-104 · reads a case built in code", tag=["@flaky"], annotation=[tms(CASE_ID), case_url(f"{CASE_FOLDER}/104")])
    def test_case_built_in_code(self): ...


@test(f"Orders of a {CART} cart", tag=["@regression", "@cross-browser"])
def test_orders_of_a_cart(page):
    page.goto(f"/cart?size={CART}")
