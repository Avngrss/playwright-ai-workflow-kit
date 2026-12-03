from src.fixtures.shop.test import case_links, describe, step, test

tms = case_links(7)


@describe("Order history (API)", tag="@regression", lock=["orders"])
class TestOrderHistory:
    @test("TC-201 · the history lists the last order", annotation=tms(201))
    def test_lists_last_order(self, answer_to, history_client):
        answer_to(
            history_client.last,
            lambda: history_client.list(),
            status=200,
            has={"items": 1},
        )

    @test.skip("TC-202 · the history pages by ten", annotation=tms(202), reason="the stand has fewer than ten orders")
    def test_pages_by_ten(self): ...

    @test.fixme(
        "TC-203 · an empty history says so",
    )
    def test_empty_history(self, history_client):
        with step("Read an empty history"):
            assert history_client.list() == [], "No orders"
