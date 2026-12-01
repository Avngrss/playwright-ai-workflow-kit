/**
 * `npm run test:feature -- <feature>` (scripts/run-tests.mjs featureRun) — `npm run kit:test`: it runs the feature
 * folder's API and UI tests, and an app or area folder of the same name does not match.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { featureRun } from "../../scripts/run-tests.mjs";

test("test:feature matches the feature folder only, in the API and UI layers", () => {
  const { args } = featureRun(["orders", "--list"]);
  assert.deepEqual(args.filter((arg) => arg.startsWith("--project=")), ["--project=api*", "--project=ui*"]);
  const filter = new RegExp(args.find((arg) => !arg.startsWith("--")));
  const matches = (file) => filter.test(file);
  assert.equal(matches("/home/qa/tests/api/shop/sales/orders/orders.api.spec.ts"), true);
  assert.equal(matches("C:\\qa\\tests\\ui\\shop\\sales\\orders\\orders.ui.spec.ts"), true);
  assert.equal(matches("/home/qa/tests/api/orders/sales/invoices/invoices.api.spec.ts"), false, "an app folder of that name");
  assert.equal(matches("/home/qa/tests/ui/shop/orders/invoices/invoices.ui.spec.ts"), false, "an area folder of that name");
  assert.equal(matches("/home/qa/tests/e2e/shop/orders/checkout.e2e.spec.ts"), false, "a journey has no feature folder");
  assert.equal(args.at(-1), "--list");
});
