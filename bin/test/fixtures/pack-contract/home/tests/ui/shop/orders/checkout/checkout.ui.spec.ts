import { expect, test } from "src/fixtures/shop/test";
import { CartPage } from "../../../../../src/pages/shop/cart.page";
import { caseLinks } from "src/reporting/tms";

const tms = caseLinks("checkout");
const CASE_FOLDER = "https://tms.example.com/cases";

test.describe("Checkout (UI)", { tag: ["@regression"] }, () => {
  test.use({ role: "manager" });

  test("TC-101 · S2 · total includes delivery", { tag: "@smoke", annotation: tms(101), lock: "cart-contents" }, async ({ page }) => {
    await test.step("Setup: a cart with two items", async () => {
      await page.goto("/cart");
    });
    await test.step("Pay and verify the total", async () => {
      await test.step("Pay", async () => {
        await page.getByRole("button", { name: "Pay" }).click();
      });
      // expect(this comment) is no check
      await expect(page.getByTestId("total"))
        .toHaveText(
          "12.50",
        );
      expect.soft(new CartPage()).toBeTruthy();
    });
  });

  test('TC-102 · the parent\'s order', { annotation: [tms("TC-102"), { type: "tms", description: "https://tms.example.com/cases/103" }] }, async ({ page }) => {
    await test.step("Open the order", () => page.goto("/orders/1"));
    expect(await page.title()).not.toBe("");
  });

  // flaky: the stand drops the session at midnight — plan note 4
  test("TC-104 · reads a case built in code", { tag: ["@flaky"], annotation: [tms(id), { type: "tms", description: `${CASE_FOLDER}/104` }] }, async () => {});
});

for (const size of ["small", "large"]) {
  test(`Orders of a ${size} cart`, { tag: ["@regression"] }, async ({ page }) => {
    await page.goto(`/cart?size=${size}`);
  });
}

const id = 105;
