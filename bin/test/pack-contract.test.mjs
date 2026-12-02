/**
 * The pack contracts (scripts/pack/contracts.md) for the active pack — `npm run kit:test`. The test list of a small
 * fixture home (bin/test/fixtures/pack-contract/home) must equal its golden JSON. The run summary's results[] rows
 * (a canned run, fixtures/pack-contract/run-summary.json) must have the contract's shape, the same fields the TS
 * reporter declares. Core's causes (scripts/report/causes.json) must be the words the TS failure reading uses.
 * After an intended change of the list, rewrite the golden file: PACK_GOLDEN=write npm run kit:test.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURES = path.join(KIT, "bin", "test", "fixtures", "pack-contract");
const HOME = path.join(FIXTURES, "home");
const GOLDEN = path.join(FIXTURES, "test-list.golden.json");
const CLI = path.join(KIT, "scripts", "pack", "cli.mjs");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Runs node code in a folder (the pack reads its test home from the working folder) and returns what it printed. */
function inHome(dir, args) {
  const done = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
  return { status: done.status, out: done.stdout, err: done.stderr };
}

test("the test list of the fixture home equals its golden file", () => {
  const { status, out, err } = inHome(HOME, [CLI, "list", "--json"]);
  assert.equal(status, 0, err);
  if (process.env.PACK_GOLDEN === "write") fs.writeFileSync(GOLDEN, out);
  assert.deepEqual(JSON.parse(out), readJson(GOLDEN));
});

test("the golden list holds what the contract promises: 1-based lines, spans, tags, cases, steps and checks", () => {
  const list = readJson(GOLDEN);
  const spec = list.files.find(({ file }) => file.endsWith("checkout.ui.spec.ts"));
  assert.deepEqual([list.version, list.language], [1, "ts"]);
  assert.deepEqual([spec.layer, spec.app, spec.area, spec.feature, spec.plan, spec.caseFolder], ["ui", "shop", "orders", "checkout", "specs/shop/orders/checkout/checkout.md", "checkout"]);
  assert.deepEqual(spec.imports, ["src/fixtures/shop/test.ts", "src/pages/shop/cart.page.ts"]);
  const [paid, parents, built, looped] = spec.tests;
  // `test(` of the first test is on line 11 (1-based), its bracket at column 7 as the runner gives it; the call closes on line 26.
  assert.deepEqual([paid.line, paid.column, paid.endLine], [11, 7, 26]);
  assert.deepEqual([paid.tags, paid.describeTags, paid.role, paid.locks, paid.scenario], [["@regression", "@smoke"], ["@regression"], "manager", ["cart-contents"], "S2"]);
  assert.deepEqual(paid.steps.map(({ title, line, endLine }) => [title, line, endLine]), [["Setup: a cart with two items", 12, 14], ["Pay and verify the total", 15, 25], ["Pay", 16, 18]]);
  // A check spans its matcher chain; "expect(" in a comment is none.
  assert.deepEqual(paid.checks, [{ line: 20, endLine: 23 }, { line: 24, endLine: 24 }]);
  assert.equal(parents.title, "TC-102 · the parent's order");
  assert.deepEqual(parents.cases, [{ key: "102", written: "TC-102", url: null, dynamic: false }, { key: "103", written: "https://tms.example.com/cases/103", url: "https://tms.example.com/cases/103", dynamic: false }]);
  assert.deepEqual(built.cases.map(({ key, url, dynamic }) => ({ key, url, dynamic })), [{ key: null, url: null, dynamic: true }, { key: null, url: null, dynamic: true }]);
  assert.equal(built.quarantineReason, "the stand drops the session at midnight — plan note 4");
  assert.deepEqual([looped.dynamicTitle, looped.describeTags, looped.role], [true, [], null]);
  const journey = list.files.find(({ file }) => file.endsWith(".e2e.spec.ts"));
  assert.deepEqual([journey.layer, journey.area, journey.feature, journey.journey, journey.plan], ["e2e", "orders", null, "repeat-order", "specs/e2e/shop/orders/repeat-order.md"]);
  assert.ok(list.files.flatMap(({ tests }) => tests).every(({ declaredAs }) => declaredAs === null || declaredAs === "skip" || declaredAs === "fixme"));
});

test("a test declared switched off is listed as the runner lists it: test.skip / test.fixme with a title, its column the word after the dot; a test.skip(condition) is none", () => {
  const history = readJson(GOLDEN).files.find(({ file }) => file.endsWith("history.api.spec.ts"));
  assert.deepEqual(
    history.tests.map(({ title, line, column, endLine, declaredAs, cases }) => [title, line, column, endLine, declaredAs, cases.map(({ key }) => key)]),
    [
      ["TC-201 · the history lists the last order", 7, 7, 13, null, ["201"]],
      ["TC-202 · the history pages by ten", 15, 8, 15, "skip", ["202"]],
      ["TC-203 · an empty history says so", 17, 10, 20, "fixme", []],
    ],
  );
  // An answer checked where the action runs is a check, its options to the closing bracket.
  assert.deepEqual(history.tests[0].checks, [{ line: 8, endLine: 12 }]);
});

test("a spec at another revision lists from its text alone, as the file would", () => {
  const file = "tests/ui/shop/orders/checkout/checkout.ui.spec.ts";
  const code = `import { listTests } from ${JSON.stringify(new URL("../../scripts/pack/ts.mjs", import.meta.url).href)};
    const text = (await import("node:fs")).readFileSync(${JSON.stringify(file)}, "utf8").replace(/\\n/g, "\\r\\n");
    process.stdout.write(JSON.stringify(listTests({ sources: { ${JSON.stringify(file)}: text } })));`;
  const { status, out, err } = inHome(HOME, ["--input-type=module", "-e", code]);
  assert.equal(status, 0, err);
  assert.deepEqual(JSON.parse(out).files, readJson(GOLDEN).files.filter((entry) => entry.file === file));
});

test("the pack is the one package.json names — ts when it names none; an unknown one stops with its name", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-pack-"));
  const index = new URL("../../scripts/pack/index.mjs", import.meta.url).href;
  const language = `import { loadPack } from ${JSON.stringify(index)}; loadPack().then((pack) => console.log(pack.language), (error) => console.log(error.message));`;
  assert.equal(inHome(dir, ["--input-type=module", "-e", language]).out.trim(), "ts");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ kit: { language: "cobol" } }));
  assert.match(inHome(dir, ["--input-type=module", "-e", language]).out, /kit\.language is "cobol" — no pack scripts\/pack\/cobol\.mjs/);
});

// ── Run summary ─────────────────────────────────────────────────────────────────────────────────
const RESULT = {
  id: "string",
  file: "string",
  line: "number",
  title: "string",
  project: "string|null",
  app: "string|null",
  layer: "string|null",
  browser: "string|null",
  status: "passed|failed|skipped",
  ran: "boolean",
  passedOnRetry: "boolean",
  cause: "string|null",
  failedSteps: "string[]",
  frameLine: "number|null",
  message: "string|null",
  at: "string",
};
const kindOf = (value) => (value === null ? "null" : Array.isArray(value) ? (value.every((each) => typeof each === "string") ? "string[]" : "array") : typeof value);
const causes = readJson(path.join(KIT, "scripts", "report", "causes.json"));

test("results[] of a run summary have the contract's fields and types, and the reporter declares the same", () => {
  const summary = readJson(path.join(FIXTURES, "run-summary.json"));
  assert.equal(summary.version, 1);
  assert.ok(summary.results.length >= 3, "the canned run has passes, a failure and a skip");
  for (const row of summary.results) {
    assert.deepEqual(Object.keys(row).sort(), Object.keys(RESULT).sort(), `${row.title}: fields`);
    for (const [field, kind] of Object.entries(RESULT)) {
      const value = row[field];
      if (field === "status") assert.ok(kind.split("|").includes(value), `${row.title}: status ${value}`);
      else assert.ok(kind.split("|").includes(kindOf(value)), `${row.title}: ${field} is ${kindOf(value)}, not ${kind}`);
    }
    assert.ok(Number.isInteger(row.line) && row.line >= 1, `${row.title}: 1-based line`);
    if (row.cause) assert.ok(causes.causes.some(({ label }) => label === row.cause), `${row.title}: cause "${row.cause}" is core's`);
    if (row.status === "passed") assert.equal(row.cause, null);
    assert.ok(!Number.isNaN(Date.parse(row.at)));
  }
  // Every test of the summary's own list is a results[] row.
  for (const failed of summary.tests) assert.ok(summary.results.some(({ id }) => id === failed.id), `${failed.title} has a results[] row`);
  assert.equal(summary.results.length, summary.counts.total);

  const declared = /export interface SummaryResult \{([\s\S]*?)\n\}/.exec(fs.readFileSync(path.join(KIT, "src", "reporting", "run-summary.ts"), "utf8"))?.[1] ?? "";
  assert.deepEqual([...declared.matchAll(/^\s{2}(\w+):/gm)].map(([, name]) => name).sort(), Object.keys(RESULT).sort());

  // errors[]: an error outside any test (a spec that does not load), the file it points at.
  assert.ok(Array.isArray(summary.errors));
  const outside = /export interface SummaryError \{([\s\S]*?)\n\}/.exec(fs.readFileSync(path.join(KIT, "src", "reporting", "run-summary.ts"), "utf8"))?.[1] ?? "";
  assert.deepEqual([...outside.matchAll(/^\s{2}(\w+):/gm)].map(([, name]) => name), ["file", "line", "message"]);
});

test("core's causes are the TS reading's words: every cause, its verdict, the verdicts' order", () => {
  const source = fs.readFileSync(path.join(KIT, "src", "reporting", "failure-cause.ts"), "utf8");
  const union = /export type Cause =([\s\S]*?);/.exec(source)?.[1] ?? "";
  assert.deepEqual([...union.matchAll(/"([^"]+)"/g)].map(([, label]) => label), causes.causes.map(({ label }) => label));
  const verdicts = /export const VERDICTS = [^[]*\[([\s\S]*?)\];/.exec(source)?.[1] ?? "";
  assert.deepEqual([...verdicts.matchAll(/"([^"]+)"/g)].map(([, verdict]) => verdict), causes.verdicts);
  for (const { id, verdict } of causes.causes) {
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(causes.verdicts.includes(verdict), `${id}: verdict "${verdict}"`);
  }
  assert.equal(new Set(causes.causes.map(({ id }) => id)).size, causes.causes.length);
});
