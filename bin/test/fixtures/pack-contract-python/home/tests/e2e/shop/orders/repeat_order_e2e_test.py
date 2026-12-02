from src.fixtures.shop.test import describe_tags, expect, step, test, tms, use

pytestmark = describe_tags("@regression")


@use(role="customer")
@test("TC-301 · a customer repeats an order", annotation=tms(301), lock="cart-contents")
def test_repeat_order(page, answer_to_on, poll):
    with step("Repeat the last order"):
        answer_to_on(page)(lambda: page.get_by_role("button", name="Repeat").click(), status=201)
    with step("The cart holds the order again"):
        poll(lambda: page.get_by_test_id("lines").count(), "Lines in the cart").to_be(2)
        expect(page, "The cart page").to_have_url("/cart")
