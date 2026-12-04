/**
 * `npm run known-bugs` — `npm run kit:test`: a row only for a real test and one of its real steps (from the pack's test
 * list, so either language), the three Ticket forms, close moving a row under `## Closed` with how it ended, list naming
 * each wait with its age; one run of the script in a TypeScript test home; the gate's "a bug claim names its sources".
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { addRow, closeRow, listRows, Refused } from "../../scripts/agent/known-bugs.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const TEMPLATE = fs.readFileSync(path.join(KIT, "specs", "known-bugs.md"), "utf8").replace(/\r\n/g, "\n").split("\n");
const TESTS = [
  { title: "TC-101 · Cart total includes delivery", layer: "ui", file: "tests/ui/shop/orders/cart/cart.ui.spec.ts", steps: ["Open the cart", "Pay and verify the total"] },
  { title: "TC-101 · Cart total includes delivery", layer: "api", file: "tests/api/shop/orders/cart/cart.api.spec.ts", steps: ["Read the cart"] },
];
const refused = (run, words) => assert.throws(run, (error) => error instanceof Refused && error.message.includes(words), words);
const activeRows = (lines) => lines.slice(0, lines.indexOf("## Closed")).filter((line) => /^\| TC-/.test(line));

test("add: a real test and one of its steps; the three Ticket forms; never a guess", () => {
  const filed = addRow(TEMPLATE, TESTS, { test: "TC-101", ticket: "SHOP-7", step: "Pay and verify the total" }, "2026-12-01");
  assert.equal(filed.row, "| TC-101 | UI | SHOP-7 | Pay and verify the total | 2026-12-01 |");
  assert.deepEqual(activeRows(filed.lines), [filed.row]);
  const question = addRow(filed.lines, TESTS, { test: "TC-101", ticket: "question: is delivery part of the total — to the product owner", step: "Read the cart" }, "2026-12-02");
  assert.equal(activeRows(question.lines).length, 2);
  assert.ok(addRow(TEMPLATE, TESTS, { test: "TC-101", ticket: "not filed", step: "Read the cart" }).row.includes("| API | not filed |"));

  refused(() => addRow(TEMPLATE, TESTS, { test: "TC-999", ticket: "not filed", step: "Open the cart" }), 'no test titled "TC-999"');
  refused(() => addRow(TEMPLATE, TESTS, { test: "TC-101", ticket: "not filed", step: "Pay" }), '"Pay" is no step of those tests');
  refused(() => addRow(TEMPLATE, TESTS, { test: "TC-101", ticket: "question:", step: "Open the cart" }), "a ticket id");
  refused(() => addRow(TEMPLATE, TESTS, { test: "TC-101", ticket: "maybe a bug", step: "Open the cart" }), "a ticket id");
  refused(() => addRow(filed.lines, TESTS, { test: "TC-101", ticket: "not filed", step: "Open the cart" }), "already there");
});

test("close: the row moves under ## Closed with the day and how; list: each wait and its age", () => {
  const { lines } = addRow(TEMPLATE, TESTS, { test: "TC-101", ticket: "not filed", step: "Open the cart" }, "2026-12-01");
  assert.deepEqual(listRows(lines, "2026-12-04"), ['TC-101 (UI) · step "Open the cart" · waits for the user\'s yes to file the bug · 3 day(s), since 2026-12-01']);
  refused(() => closeRow(lines, { test: "TC-101", how: "gone" }), "--how");
  const closed = closeRow(lines, { test: "TC-101", how: "fixed before it was filed" }, "2026-12-04");
  assert.equal(closed.row, "| TC-101 | UI | not filed | Open the cart | 2026-12-01 | 2026-12-04 | fixed before it was filed |");
  assert.deepEqual(activeRows(closed.lines), []);
  assert.ok(closed.lines.slice(closed.lines.indexOf("## Closed")).includes(closed.row));
  assert.deepEqual(listRows(closed.lines), []);
  // A file of an older home without the Closed section gets one.
  const old = closeRow(["| Test | Layer | Ticket | Fails at step | Since |", "|---|---|---|---|---|", "| TC-101 | UI | SHOP-7 | Open the cart | 2026-11-01 |", ""], { test: "TC-101", how: "fixed" }, "2026-12-04");
  assert.deepEqual(old.lines.slice(-4), ["| Test | Layer | Ticket | Fails at step | Since | Closed | How |", "|---|---|---|---|---|---|---|", "| TC-101 | UI | SHOP-7 | Open the cart | 2026-11-01 | 2026-12-04 | fixed |", ""]);
});

test("npm run known-bugs in a test home: the step comes from the pack's test list", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-known-bugs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("specs/known-bugs.md", TEMPLATE.join("\r\n"));
  write(
    "tests/ui/shop/orders/cart/cart.ui.spec.ts",
    ['import { expect, test } from "src/fixtures/shop/test";', "", 'test("TC-101 · Cart total includes delivery", { tag: "@regression" }, async ({ page }) => {', '  await test.step("Pay and verify the total", async () => {', '    await expect(page, "The cart").toHaveTitle("Cart");', "  });", "});", ""].join("\n"),
  );
  const run = (...args) => spawnSync(process.execPath, [path.join(KIT, "scripts", "agent", "known-bugs.mjs"), ...args], { cwd: dir, encoding: "utf8" });
  const wrong = run("add", "TC-101", "--ticket", "not filed", "--step", "Pay");
  assert.equal(wrong.status, 1, wrong.stdout + wrong.stderr);
  assert.match(wrong.stdout, /"Pay and verify the total"/);
  const added = run("add", "TC-101", "--ticket", "not filed", "--step", "Pay and verify the total");
  assert.equal(added.status, 0, added.stdout + added.stderr);
  const text = fs.readFileSync(path.join(dir, "specs", "known-bugs.md"), "utf8");
  assert.match(text, /\| TC-101 \| UI \| not filed \| Pay and verify the total \| \d{4}-\d{2}-\d{2} \|\r\n/);
  assert.ok(!/[^\r]\n/.test(text), "the file's line endings kept");
  assert.match(run("list").stdout, /waits for the user's yes to file the bug · 0 day\(s\)/);
});

test("the gate: a case Blocked as a bug on this branch names its sources — a ticket and a product file; older lines keep what they had", (t) => {
  for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-bug-claim-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const git = (...args) => spawnSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd: dir, encoding: "utf8" });
  const map = fs.readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8").replace(/\r\n/g, "\n").replace("| default | default-ui | UI |", "| shop | shop-web | UI |").replace("| default | default-api | API |", "| shop | shop-api | API |");
  write("specs/project-map.md", map);
  const PLAN = "specs/shop/orders/cart/cart.md";
  const blocked = (title, searched) => `- ${title} · TMS: — · Blocked since 2026-12-01 — possible bug: the total skips delivery · searched: ${searched}`;
  const plan = (...notNow) => ["# Orders — Cart", "- Ticket: none", "- Cases: none", "", "## Test cases", "", "## Not now", ...notNow, "", "## Change log", "- 2026-12-01 — new plan — cases affected: none, new plan", ""].join("\n");
  write(PLAN, plan(blocked("Total with delivery", "none (no access)")));
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "home");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !["CI", "GITHUB_ACTIONS"].includes(name)));
  const gate = () => spawnSync(process.execPath, [path.join(KIT, "scripts", "gate", "check.mjs")], { cwd: dir, encoding: "utf8", env: { ...env, AQA_BASE_BRANCH: "" } }).stdout;
  const RULE = /Blocked as a bug without the sources read \(([^)]*)\)/;
  assert.doesNotMatch(gate(), RULE, "a line committed before: left as written");

  write(PLAN, plan(blocked("Total with delivery", "none (no access)"), blocked("Total with a coupon", "docs/cart.md")));
  assert.equal(RULE.exec(gate())?.[1], '"Total with a coupon"', "only the line added now");

  write(PLAN, plan(blocked("Total with delivery", "none (no access)"), blocked("Total with a coupon", "SHOP-210 (its comment: delivery is added at payment); web-shop/src/cart/total.ts")));
  assert.doesNotMatch(gate(), RULE, "a ticket and a product file named");
});
