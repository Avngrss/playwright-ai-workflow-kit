/**
 * `npm run test:feature -- <feature>` (scripts/run-tests.mjs featureRun) — `npm run kit:test`: core asks for the
 * feature folder's API and UI tests as a selection, and the TS pack (scripts/pack/ts/run.mjs argsOf) says it to
 * Playwright so that an app or area folder of the same name does not match. The second pass's causes are core's list.
 */
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { argsOf } from "../../scripts/pack/ts/run.mjs";
import { featureRun, slowCauses } from "../../scripts/run-tests.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("test:feature matches the feature folder only, in the API and UI layers", () => {
  const { selection, extra } = featureRun(["orders", "--list"]);
  assert.deepEqual(selection, { layers: ["api", "ui"], feature: "orders" });
  assert.deepEqual(extra, ["--list"]);
  const args = argsOf(selection);
  assert.deepEqual(args.filter((arg) => arg.startsWith("--project=")), ["--project=api*", "--project=ui*"]);
  const filter = new RegExp(args.find((arg) => !arg.startsWith("--")));
  const matches = (file) => filter.test(file);
  assert.equal(matches("/home/qa/tests/api/shop/sales/orders/orders.api.spec.ts"), true);
  assert.equal(matches("C:\\qa\\tests\\ui\\shop\\sales\\orders\\orders.ui.spec.ts"), true);
  assert.equal(matches("/home/qa/tests/api/orders/sales/invoices/invoices.api.spec.ts"), false, "an app folder of that name");
  assert.equal(matches("/home/qa/tests/ui/shop/orders/invoices/invoices.ui.spec.ts"), false, "an area folder of that name");
  assert.equal(matches("/home/qa/tests/e2e/shop/orders/checkout.e2e.spec.ts"), false, "a journey has no feature folder");
});

test("a selection reads as the projects, tags and exclusions the npm scripts always ran", () => {
  assert.deepEqual(argsOf({ layers: ["smoke", "api", "ui", "e2e"], tags: ["@smoke"], exclude: ["@wip", "@flaky"] }), [
    "--project=smoke*", "--project=api*", "--project=ui*", "--project=e2e*", "--grep", "@smoke", "--grep-invert", "@wip|@flaky",
  ]);
  assert.deepEqual(argsOf({ layers: ["ui"], browsers: ["firefox"], apps: ["shop", "crm"] }), ["--project=ui:shop", "--project=ui:crm", "--project=firefox:shop", "--project=firefox:crm"]);
  assert.deepEqual(argsOf({ lastFailed: true }), ["--last-failed"]);
});

test("the second pass reruns the causes core's list marks as the stand's alone", () => {
  assert.deepEqual([...slowCauses(KIT)].sort(), ["out of time", "stand unavailable"]);
});
