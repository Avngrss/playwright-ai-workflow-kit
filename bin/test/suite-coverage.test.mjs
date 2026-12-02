/**
 * Coverage, the confirm and the test result read the pack's test list and the run summary — `npm run kit:test`: core
 * keeps reports/last-results.json from the run summary's results[]; suite:coverage takes each case from the test list
 * (a number, a written id, a spelled URL) and counts a link built in code as "link unread"; the test result's new and
 * removed tests come from the list of the spec at HEAD and now.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { keepLastResults, lastResultsOf } from "../../scripts/report/last-results.mjs";
import { gitChanges } from "../../scripts/agent/test-result.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE_HOME = path.join(KIT, "bin", "test", "fixtures", "pack-contract", "home");
const SPEC = "tests/ui/shop/orders/checkout/checkout.ui.spec.ts";
const write = (root, file, text) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const row = (title, extra = {}) => ({ id: title, file: SPEC, line: 1, title, project: "ui:shop", app: "shop", layer: "ui", browser: null, status: "passed", ran: true, passedOnRetry: false, cause: null, failedSteps: [], frameLine: null, message: null, at: "2026-12-01T09:01:00.000Z", ...extra });

test("last-results from the run summary: rows that ran, stamped with the run's start; the rest kept; a gone spec leaves; a spoiled run adds none", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kit-last-results-"));
  write(home, SPEC, "");
  const summary = { version: 1, startedAt: "2026-12-01T09:00:00.000Z", results: [row("TC-101 · S2 · total includes delivery", { status: "failed" }), row("Never ran", { status: "skipped", ran: false }), row("A known bug", { status: "skipped" }), row("Passed on a retry", { passedOnRetry: true, cause: "stand was slow" })] };
  assert.deepEqual(lastResultsOf(summary).map(({ title, status, at }) => [title, status, at]), [
    ["TC-101 · S2 · total includes delivery", "failed", "2026-12-01T09:00:00.000Z"],
    ["A known bug", "skipped", "2026-12-01T09:00:00.000Z"],
    ["Passed on a retry", "failed", "2026-12-01T09:00:00.000Z"],
  ]);
  const kept = [
    { app: "shop", file: SPEC, title: "Never ran", project: "ui:shop", status: "passed", at: "2026-11-30T09:00:00.000Z" },
    { app: "shop", file: "tests/ui/shop/gone/gone.ui.spec.ts", title: "Gone", project: "ui:shop", status: "passed", at: "2026-11-30T09:00:00.000Z" },
  ];
  write(home, "reports/last-results.json", JSON.stringify({ tests: kept }));
  write(home, "reports/run-summary.json", JSON.stringify(summary));
  process.env.AQA_SPOILED_RUN = "1";
  try {
    keepLastResults(home);
  } finally {
    delete process.env.AQA_SPOILED_RUN;
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, "reports/last-results.json"), "utf8")).tests, kept, "a spoiled run says nothing");
  keepLastResults(home, { since: Date.now() + 60_000 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, "reports/last-results.json"), "utf8")).tests, kept, "a summary older than the run is not this run's");
  keepLastResults(home);
  const tests = JSON.parse(fs.readFileSync(path.join(home, "reports/last-results.json"), "utf8")).tests;
  assert.deepEqual(tests.map(({ title, status }) => [title, status]), [["A known bug", "skipped"], ["Never ran", "passed"], ["Passed on a retry", "failed"], ["TC-101 · S2 · total includes delivery", "failed"]]);
  assert.deepEqual(Object.keys(tests[0]), ["app", "file", "title", "project", "status", "at"]);
});

test("suite:coverage from the test list: a number, a written id and a spelled URL are cases; a link built in code is link unread", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kit-coverage-"));
  fs.cpSync(FIXTURE_HOME, home, { recursive: true });
  write(home, "specs/project-map.md", "# Project map\n\n## Test cases (TMS)\n\n- tms: Example TMS\n- case link shop: https://tms.example.test/{folder}/case/{id}\n");
  write(home, "reports/last-results.json", JSON.stringify({ tests: [{ app: "shop", file: SPEC, title: "TC-101 · S2 · total includes delivery", project: "ui:shop", status: "passed", at: "2026-12-01T09:00:00.000Z" }] }));
  const coverage = (...args) => spawnSync(process.execPath, [path.join(KIT, "scripts", "agent", "suite-coverage.mjs"), "--app", "shop", ...args], { cwd: home, encoding: "utf8" });
  const json = coverage();
  assert.equal(json.status, 0, json.stderr);
  const data = JSON.parse(json.stdout);
  assert.deepEqual(Object.keys(data.cases), ["101", "102", "103", "201", "202"]);
  // A test declared test.skip("…") is a test of its case, as the runner's list always counted it.
  assert.deepEqual([data.cases[202].tests[0].title, data.cases[202].tests[0].url], ["TC-202 · the history pages by ten", "https://tms.example.test/history/case/202"]);
  assert.deepEqual([data.cases[101].tests[0].url, data.cases[101].lastRun, data.cases[101].tests[0].scenario], ["https://tms.example.test/checkout/case/101", "passed", "S2"]);
  assert.equal(data.cases[102].tests[0].url, "https://tms.example.test/checkout/case/102", "tms(\"TC-102\") takes the number");
  assert.equal(data.cases[103].tests[0].url, "https://tms.example.com/cases/103", "a spelled URL stays as written");
  assert.deepEqual(data.linkUnread.map(({ title, line, written }) => [title, line, written]), [
    ["TC-104 · reads a case built in code", 34, "id"],
    ["TC-104 · reads a case built in code", 34, "`${CASE_FOLDER}/104`"],
  ]);
  const table = coverage("--table");
  assert.equal(table.status, 0, table.stderr);
  assert.match(table.stdout, /^- Link unread \(2\): TC-104 · reads a case built in code \(tests\/ui\/shop\/orders\/checkout\/checkout\.ui\.spec\.ts:34\) · .* — the case link is built in code, so no case counts it/m);
});

test("the test result's new and removed tests: the pack's list of the spec at HEAD and now", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "kit-test-result-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=kit", "-c", "user.email=kit@example.invalid", ...args], { cwd: repo, stdio: "pipe" });
  const spec = "tests/ui/shop/account/addresses/addresses.ui.spec.ts";
  write(repo, spec, `test("Customer adds an address", async () => {});\ntest('A street\\'s field is required', async () => {});\n`);
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "spec");
  write(repo, spec, `test("Customer adds a delivery address", async () => {});\ntest('A street\\'s field is required', async () => {});\ntest("Customer deletes an address", async () => {});\n`);
  const { newTests, removed, changedSpecs } = gitChanges(repo, [spec]);
  assert.deepEqual(newTests.map(({ title }) => title), ["Customer adds a delivery address", "Customer deletes an address"]);
  assert.deepEqual(removed.map(({ title }) => title), ["Customer adds an address"]);
  assert.deepEqual(changedSpecs, [spec]);
});
