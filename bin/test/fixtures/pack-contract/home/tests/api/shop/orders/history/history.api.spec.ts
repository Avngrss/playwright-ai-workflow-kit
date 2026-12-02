import { test } from "src/fixtures/shop/test";
import { caseLinks } from "src/reporting/tms";

const tms = caseLinks("history");

test.describe("Order history (API)", { tag: ["@regression"] }, () => {
  test("TC-201 · the history lists the last order", { annotation: tms(201) }, async ({ answerTo, orders }) => {
    await answerTo(
      "orders.history",
      () => orders.history(),
      { status: 200, has: { count: 1 } },
    );
  });

  test.skip("TC-202 · the history pages by ten", { annotation: tms(202) }, async () => {});

    test.fixme(
      "TC-203 · an empty history says so",
      async () => {},
    );

  test.skip(true, "a condition, not a declared test");
});
