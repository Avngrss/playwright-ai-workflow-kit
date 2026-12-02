/**
 * The spec and check rules of `qa:gate` — checks in the step (scripts/pack/ts/gate/reading.mjs), scope tags
 * (scripts/gate/specs.mjs), nothing focused or skipped (scripts/pack/ts/gate/patterns.mjs), undos a run cut short keeps and baseline periods' sign-off (scripts/pack/ts/gate/support.mjs) — and the text scanner the
 * reading rules use — `npm run kit:test`. Each test builds a small project in a temp folder (git, the map, a
 * spec or an app's rule) and runs the kit's gate there; only the lines a rule writes are read.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const API_SPEC = "tests/api/shop/orders/orders/orders.api.spec.ts";
const UI_SPEC = "tests/ui/shop/orders/orders/orders.ui.spec.ts";
const RULE = "src/assertions/shop/orders.ts";

/** A project with the map (app "shop", UI and API) and git on main; `write`, `commit`, `gate` in it. */
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-check-rules-"));
  const git = (...args) => execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd: dir, stdio: "pipe", encoding: "utf8" });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  git("init", "-q", "-b", "main");
  write(
    "specs/project-map.md",
    fs
      .readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8")
      .replace("| default | default-ui | UI |", "| shop | shop-web | UI |")
      .replace("| default | default-api | API |", "| shop | shop-api | API |"),
  );
  return {
    write,
    commit: (...files) => {
      git("add", "-f", ...files);
      git("commit", "-q", "-m", "base");
    },
    gate: () => {
      const done = spawnSync(process.execPath, [path.join(KIT, "scripts/gate/check.mjs")], { cwd: dir, encoding: "utf8" });
      return `${done.stdout}${done.stderr}`;
    },
  };
}

const lines = (out, words) => out.split("\n").filter((line) => line.includes(words));

/** An API spec of one test: its options and its step's body. */
const apiSpec = (options, body = 'const answer = await answerOf(orders.get("1"));\n      expect(answer.status, answer.says).toBe(200);', describe = "") =>
  [
    'import { expect, test } from "src/fixtures/shop/test";',
    'import { answerOf, expectJson } from "src/assertions/shared/http";',
    "",
    `test.describe("Orders (API)", ${describe ? `${describe}, ` : ""}() => {`,
    `  test("Reads an order", ${options}async ({ orders }) => {`,
    '    await test.step("Read the order", async () => {',
    `      ${body}`,
    "    });",
    "  });",
    "});",
    "",
  ].join("\n");

test("an app's rule calling expect fails while new, warns once committed; an asymmetric matcher alone is no check", () => {
  const home = project();
  home.write(RULE, 'import { expect } from "@playwright/test";\nexport function expectPaid(order: { paid: boolean }): void {\n  expect(order.paid, "Paid").toBe(true);\n}\n');
  const fresh = home.gate();
  home.commit(RULE);
  home.write(RULE, 'import { expect } from "@playwright/test";\nexport function expectPaid(order: { paid: boolean }): void {\n  expect(order.paid, "Paid").toBe(true);\n}\n// changed\n');
  const committed = home.gate();
  home.write("src/assertions/shop/paid.ts", 'import { expect } from "@playwright/test";\nexport const paidOrder = expect.objectContaining({ paid: true });\nexport const named = "expect(x)";\n');
  const matcher = home.gate();
  assert.match(lines(fresh, "src/assertions/shop/orders.ts").join("\n"), /^✗ .*checks inside \(expect at line 3\)/m, fresh);
  assert.match(lines(committed, "src/assertions/shop/orders.ts").join("\n"), /^! .*checks inside/m, committed);
  assert.deepEqual(lines(matcher, "src/assertions/shop/paid.ts"), [], matcher);
});

test("an expect( inside a comment of a new app rule is no check", () => {
  const home = project();
  home.write(
    RULE,
    [
      "/** Rows that break the rule; the step: expect(unpaid(orders)).toEqual([]) */",
      "export function unpaid(orders: { paid: boolean }[]): unknown[] {",
      "  const x = orders.filter((order) => !order.paid);",
      "  return x; // the step: expect(rows(x)).toEqual([])",
      "  /* expect(x).toHaveLength(0) */",
      "}",
      "",
    ].join("\n"),
  );
  const out = home.gate();
  assert.deepEqual(lines(out, "checks inside"), [], out);
});

test("scope tags: one per test, a describe's reaches its tests; a layer tag and an older helper are warned in a spec being written", () => {
  const home = project();
  home.write(API_SPEC, apiSpec('{ tag: ["@regression"] }, '));
  const scoped = home.gate();
  home.write(API_SPEC, apiSpec(""));
  const none = home.gate();
  home.write(API_SPEC, apiSpec("", undefined, '{ tag: ["@regression"] }'));
  const inherited = home.gate();
  home.write(API_SPEC, apiSpec('{ tag: ["@api", "@regression"] }, ', 'const order = await expectJson(orders.get("1"));\n      expect(order, "Order").toBeDefined();'));
  const older = home.gate();
  assert.deepEqual(lines(scoped, "orders.api.spec.ts"), [], scoped);
  assert.match(lines(none, "orders.api.spec.ts").join("\n"), /^✗ .*"Reads an order" has no scope tag/m, none);
  assert.deepEqual(lines(inherited, "orders.api.spec.ts"), [], inherited);
  assert.match(lines(older, "orders.api.spec.ts").join("\n"), /^! .*a layer tag \(@api \/ @ui \/ @e2e\) is no longer needed/m, older);
  assert.match(lines(older, "orders.api.spec.ts").join("\n"), /^! .*expectJson checks inside a helper/m, older);
});

test("a focused test or a skipped step fails; expect.poll counts as the spec's check", () => {
  const home = project();
  home.write(API_SPEC, apiSpec('{ tag: ["@regression"] }, ').replace('test("Reads', 'test.only("Reads'));
  const focused = home.gate();
  home.write(API_SPEC, apiSpec('{ tag: ["@regression"] }, ', 'await test.step.skip("Later", async () => {});\n      await expect.poll(() => orders.count()).toBe(1);'));
  const skipped = home.gate();
  assert.match(lines(focused, "orders.api.spec.ts").join("\n"), /^✗ .*focuses or skips part of the suite/m, focused);
  assert.match(lines(skipped, "orders.api.spec.ts").join("\n"), /^✗ .*focuses or skips part of the suite/m, skipped);
  assert.doesNotMatch(skipped, /checks nothing/, skipped);
});

test("the reading rules read a template literal's text as text and its ${…} as code, line numbers kept", () => {
  const home = project();
  const spec = (inside) =>
    [
      'import { expect, test } from "src/fixtures/shop/test";',
      "",
      'test.describe("Orders (UI)", () => {',
      '  test("Shows an order", { tag: ["@regression"] }, async ({ ordersPage }) => {',
      '    await test.step("Open the order and verify it", async () => {',
      "      await ordersPage.open();",
      `      expect(await ordersPage.title(), "Title").toBe(\`Order (row) => \${${inside}}\`);`,
      "    });",
      "  });",
      "});",
      "",
    ].join("\n");
  home.write(UI_SPEC, spec("ordersPage.count"));
  const text = home.gate();
  home.write(UI_SPEC, spec("ordersPage.items.map((item) => item.id)"));
  const code = home.gate();
  assert.deepEqual(lines(text, "the test shapes data itself"), [], text);
  assert.match(lines(code, "the test shapes data itself").join("\n"), /a function with parameters \(line 7\).*a list shaped \(line 7\)/, code);
});

test("a disposable fixture needs cleanup.undo or a sweep entry; a cleanup.add that changes the stand is warned", () => {
  const home = project();
  const FIXTURE = "src/fixtures/shop/data.fixture.ts";
  const fixture = (teardown) =>
    [
      'import { expect, test as base } from "../test";',
      "",
      "export const test = base.extend<{ disposableOrder: { id: string } }>({",
      "  disposableOrder: async ({ cleanup }, use) => {",
      '    const id = "1";',
      `    ${teardown}`,
      "    await use({ id });",
      "  },",
      "});",
      "",
      "export { expect };",
      "",
    ].join("\n");
  home.write(FIXTURE, fixture("cleanup.add(() => fetch(`orders/${id}`, { method: \"DELETE\" }));"));
  const memory = home.gate();
  home.write(FIXTURE, fixture('cleanup.undo({ method: "DELETE", path: `orders/${id}`, label: `order ${id}` });'));
  const journal = home.gate();
  home.write(FIXTURE, fixture("cleanup.add(() => page.close());"));
  const tab = home.gate();
  assert.match(lines(memory, FIXTURE).join("\n"), /^✗ .*disposableOrder creates data that a run cut short leaves on the stand/m, memory);
  assert.match(lines(memory, FIXTURE).join("\n"), /^! .*cleanup\.add at line 6 changes the stand/m, memory);
  assert.deepEqual(lines(journal, "disposableOrder"), [], journal);
  assert.deepEqual(lines(journal, "cleanup.add at line"), [], journal);
  assert.deepEqual(lines(tab, "cleanup.add at line"), [], tab);
});

test("cleanup.add: closing a page, tab or context or removing a route passes with any arguments, chain or block body; a stand change is warned", () => {
  const home = project();
  const spec = (...cleanups) =>
    [
      'import { expect, test } from "src/fixtures/shop/test";',
      "",
      'test.describe("Orders (UI)", () => {',
      '  test("Shows an order", { tag: ["@regression"] }, async ({ page, managerPage, tab, api, cleanup }) => {',
      '    await test.step("Open the order", async () => {',
      ...cleanups.map((line) => `      ${line}`),
      "      await expect(page).toHaveTitle(/Order/);",
      "    });",
      "  });",
      "});",
      "",
    ].join("\n");
  home.write(
    UI_SPEC,
    spec(
      'cleanup.add(() => page.unroute("**/api/orders"));',
      "cleanup.add(() => managerPage.context().close());",
      "cleanup.add(async () => { await tab.close(); });",
      "cleanup.add(async () => {",
      '  await page.unrouteAll({ behavior: "ignoreErrors" });',
      "});",
    ),
  );
  const allowed = home.gate();
  home.write(UI_SPEC, spec("cleanup.add(async () => {", '  await api.delete("orders/1");', "});", 'cleanup.add(() => page.request.post("orders/1/restore"));'));
  const stand = home.gate();
  assert.deepEqual(lines(allowed, "cleanup.add at line"), [], allowed);
  assert.deepEqual(
    lines(stand, "cleanup.add at line").map((line) => /at line (\d+)/.exec(line)[1]),
    ["6", "9"],
    stand,
  );
});

test("a baseline period: a closed period and a full sign-off pass; an open period, a missing or placeholder sign-off fail", async () => {
  const { baselineProblems } = await import("../../scripts/pack/ts/gate/support.mjs");
  const file = (period, signedOff) =>
    [
      'import { baseline } from "src/data/baseline";',
      "",
      "export const marchSales = baseline({",
      '  scope: "the kept shop",',
      `  period: ${period},`,
      `  signedOff: ${signedOff},`,
      "  values: { orders: 12, total: 340.5 },",
      "});",
      "",
    ].join("\n");
  const closed = '{ from: "2026-03-01", to: "2026-03-31" }';
  const signed = '{ on: "2026-04-02", by: "QA engineer", how: "the payment system\'s export for March" }';
  assert.deepEqual(baselineProblems(file(closed, signed), "2026-12-01"), []);
  assert.match(baselineProblems(file('{ from: "2026-11-01", to: "2026-12-31" }', signed), "2026-12-01").join("\n"), /ends 2026-12-31, not before today/);
  assert.match(baselineProblems(file(closed, '{ on: "2026-04-02", by: "<a role>", how: "the export" }'), "2026-12-01").join("\n"), /is not signed off/);
  assert.match(baselineProblems(file("{}", signed), "2026-12-01").join("\n"), /names no period/);
  assert.match(baselineProblems("export const x = 1;\n").join("\n"), /holds no baseline/);

  const home = project();
  home.write("src/data/datasets/shop/sales.baseline.ts", file(closed, '{ on: "2026-04-02", by: "QA engineer", how: "checked" }'));
  const out = home.gate();
  assert.match(lines(out, "sales.baseline.ts").join("\n"), /^✗ .*its baseline period is not signed off/m, out);
  assert.deepEqual(lines(out, "outside the support-code layout").filter((line) => line.includes("baseline")), [], out);
});
