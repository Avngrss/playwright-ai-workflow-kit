/**
 * `npm run can-fail:pick` — `npm run kit:test`: in a TypeScript home and in a Python home (temp git repos), a test whose
 * check now expects something else gets its ready spoiled line, a test whose locator alone changed needs none, and an
 * unchanged test is not named. Core maps the diff to tests and checks through the pack's test list; the spoil is the
 * pack's (`spoilOf`). Then each pack's spoils and expectations on their own lines.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT, PACK } from "./python-home.mjs";

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
const ts = await import(pathToFileURL(path.join(KIT, "scripts", "pack", "ts", "spoil.mjs")).href);
const py = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "spoil.mjs")).href);

const HOMES = {
  ts: {
    file: "tests/ui/shop/orders/cart/cart.ui.spec.ts",
    before: [
      'import { expect, test } from "src/fixtures/shop/test";',
      "",
      'test("TC-101 · Paid order shows its status", { tag: "@regression" }, async ({ page }) => {',
      '  await test.step("Open the order", async () => {',
      '    await page.goto("/orders/1");',
      "  });",
      '  await expect(page.getByTestId("status"), "Status").toHaveText("Paid");',
      "});",
      "",
      'test("TC-102 · Pay is disabled for an empty cart", { tag: "@regression" }, async ({ page }) => {',
      '  await page.goto("/cart");',
      '  await expect(page.getByRole("button", { name: "Pay" }), "Pay").toBeDisabled();',
      "});",
      "",
      'test("TC-103 · The cart lists its items", { tag: "@regression" }, async ({ page }) => {',
      '  await page.goto("/cart");',
      '  await expect(page.getByTestId("item"), "Items").toHaveCount(2);',
      "});",
      "",
    ],
    edits: [
      ['toHaveText("Paid")', 'toHaveText("Paid in full")'],
      ['getByTestId("item")', 'getByTestId("cart-item")'],
    ],
    spoiled: '  await expect(page.getByTestId("status"), "Status").toHaveText("Paid in full (spoiled)");',
  },
  python: {
    file: "tests/ui/shop/orders/cart/cart_ui_test.py",
    before: [
      "from src.fixtures.shop.test import expect, step, test",
      "",
      "",
      '@test("TC-101 · Paid order shows its status", tag="@regression")',
      "def test_paid_order(page):",
      '    with step("Open the order"):',
      '        page.goto("/orders/1")',
      '    expect(page.get_by_test_id("status"), "Status").to_have_text("Paid")',
      "",
      "",
      '@test("TC-102 · Pay is disabled for an empty cart", tag="@regression")',
      "def test_pay_disabled(page):",
      '    page.goto("/cart")',
      '    expect(page.get_by_role("button", name="Pay"), "Pay").to_be_disabled()',
      "",
      "",
      '@test("TC-103 · The cart lists its items", tag="@regression")',
      "def test_cart_items(page):",
      '    page.goto("/cart")',
      '    expect(page.get_by_test_id("item"), "Items").to_have_count(2)',
      "",
    ],
    edits: [
      ['to_have_text("Paid")', 'to_have_text("Paid in full")'],
      ['get_by_test_id("item")', 'get_by_test_id("cart-item")'],
    ],
    spoiled: '    expect(page.get_by_test_id("status"), "Status").to_have_text("Paid in full (spoiled)")',
  },
};

/** The kit's scripts as a home of that language has them (bin/test/page-look.test.mjs does the same). */
function scriptsFor(t, language) {
  if (language === "ts") return path.join(KIT, "scripts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-can-fail-scripts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(KIT, "scripts"), path.join(dir, "scripts"), { recursive: true });
  fs.cpSync(path.join(PACK, "scripts"), path.join(dir, "scripts"), { recursive: true });
  return path.join(dir, "scripts");
}

for (const language of ["ts", "python"]) {
  test(`can-fail:pick in a ${language === "ts" ? "TypeScript" : "Python"} home: a changed check → its spoiled line; a locator only → none; unchanged → not named`, { skip: language === "python" && !pythonCommand(PACK) && "no Python on this machine (set AQA_PYTHON)" }, (t) => {
    for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
    const { file, before, edits, spoiled } = HOMES[language];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kit-can-fail-${language}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
    const write = (name, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    };
    const git = (...args) => spawnSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", "-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8" });
    write("package.json", JSON.stringify({ name: "can-fail", private: true, kit: { language } }));
    write(file, before.join("\n"));
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "home");
    const pick = () => spawnSync(process.execPath, [path.join(scriptsFor(t, language), "agent", "can-fail-pick.mjs")], { cwd: dir, encoding: "utf8" });

    const quiet = pick();
    assert.equal(quiet.status, 0, quiet.stdout + quiet.stderr);
    assert.match(quiet.stdout, /No spec changed\./);

    write(file, edits.reduce((text, [from, to]) => text.replace(from, to), before.join("\n")));
    const out = pick();
    assert.equal(out.status, 0, out.stdout + out.stderr);
    const lineOf = (text) => before.findIndex((line) => line.includes(text)) + 1;
    assert.ok(out.stdout.includes(`"TC-101 · Paid order shows its status" — needs --can-fail (a check changed: line ${lineOf(edits[0][0])})`), out.stdout);
    assert.ok(out.stdout.includes(`--can-fail "${file}:${lineOf(edits[0][0])}=${spoiled.replace(/(["\\$`])/g, "\\$1")}"`), out.stdout);
    assert.ok(out.stdout.includes('"TC-103 · The cart lists its items" — none: only locators, steps or other code changed'), out.stdout);
    assert.ok(!out.stdout.includes("TC-102"), "an unchanged test is not named");
    assert.match(out.stdout, /Confirm each proposed line is the test's MAIN check/);
  });
}

test("each pack's spoil and expectation of a check line", () => {
  assert.equal(ts.spoilOf("await expect(save).toBeEnabled();"), "await expect(save).toBeDisabled();");
  assert.equal(ts.spoilOf("await expect(rows).toHaveCount(3);"), "await expect(rows).toHaveCount(4);");
  assert.equal(ts.spoilOf('expect(answer.status, "Status").toBe("paid");'), 'expect(answer.status, "Status").toBe("paid (spoiled)");');
  assert.equal(ts.spoilOf("await expect(title).toHaveText(`Order ${id}`);"), undefined, "a text built in code: by hand");
  assert.equal(ts.expectationOf('expect(page.getByTestId("a"), "A").toHaveText("x")'), ts.expectationOf('expect(page.getByTestId("b"), "A")\n  .toHaveText("x")'));
  assert.ok(ts.statesExpected("const expectedTotal = 12;") && ts.statesExpected("shownCart({ ...cart })") && !ts.statesExpected("await cart.open();"));

  assert.equal(py.spoilOf("    expect(save).to_be_enabled()"), "    expect(save).to_be_disabled()");
  assert.equal(py.spoilOf("    expect(rows).to_have_count(3)"), "    expect(rows).to_have_count(4)");
  assert.equal(py.spoilOf('    assert cart.total() == 12, "Total"'), '    assert cart.total() == 13, "Total"');
  assert.equal(py.spoilOf('    assert answer["status"] == "paid", "Status"'), '    assert answer["status"] == "paid (spoiled)", "Status"');
  assert.equal(py.spoilOf("    assert answer.ok is True"), "    assert answer.ok is False");
  assert.equal(py.spoilOf('    expect(title).to_have_text(f"Order {order_id}")'), undefined, "an f-string: by hand");
  assert.equal(py.expectationOf('expect(page.get_by_test_id("a"), "A").to_have_text("x")'), py.expectationOf('expect(page.get_by_test_id("b"), "A").to_have_text(\n    "x"\n)'));
  assert.ok(py.statesExpected("expected_total = 12") && py.statesExpected("shown_cart(cart)") && !py.statesExpected("cart.open()"));
});
