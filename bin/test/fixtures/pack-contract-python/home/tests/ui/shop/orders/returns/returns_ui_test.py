from src.fixtures.shop.test import describe, expect, step, test


@describe("Returns (UI)", tag=["@regression"])
class TestReturns:
    @test("TC-401 · a return is listed")
    def test_return_listed(self, page):
        with step("Open the returns"):
            page.goto("/returns"
        expect(page.get_by_test_id("returns"), "Returns shown").to_be_visible()

    @test("TC-402 · a return can be cancelled", tag="@smoke")
    def test_return_cancelled(self, page):
        with step("Cancel the return"):
            page.get_by_role("button", name="Cancel").click()
