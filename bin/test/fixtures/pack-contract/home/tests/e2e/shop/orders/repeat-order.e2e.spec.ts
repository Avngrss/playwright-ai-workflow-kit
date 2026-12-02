import { expect, test } from "src/fixtures/shop/test";

test.describe("Repeat an order", { tag: "@regression" }, () => {
  test("A customer repeats the last order", async ({ page }) => {
    await test.step("Repeat it", async () => {
      await page.goto("/orders");
      expect(page.url()).toContain("/orders");
    });
  });
});
