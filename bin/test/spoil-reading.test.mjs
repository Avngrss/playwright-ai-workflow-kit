/**
 * How verify reads a spoiled check (scripts/agent/spoil-reading.mjs) — `npm run kit:test`: from the run summary's
 * rows (results[]) against the test list's spans taken before the spoil — red at its line (the frame on it or in the
 * same check), red elsewhere (another line, a stand cause, a spoiled `check:` whose answer failed its status first; a refusal on
 * a line checking the status is that line's check),
 * blind (a pass), not run (the spec does not load, the stand smoke failed, a row that did not run).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readSpoil } from "../../scripts/agent/spoil-reading.mjs";

const FILE = "tests/api/shop/orders/orders.api.spec.ts";
const TITLE = "TC-301 · An order's totals add up";
// The test list's test (scripts/pack/contracts.md §Test list) as verify hands it over: line 2 to 12, one step 3–11,
// a one-line check on 4 and an answer checked over 6–9.
const TEST = { title: TITLE, line: 2, end: 12, dynamicTitle: false, checks: [{ line: 4, endLine: 4 }, { line: 6, endLine: 9 }] };
const STEP = { title: "Read the orders and verify the totals", line: 3, endLine: 11 };
const spoil = (line, text = "x") => ({ file: FILE, line, text, tests: [TEST], step: STEP });
/** One results[] row of the run summary (scripts/pack/contracts.md §Run summary). */
const row = (extra = {}) => ({
  id: "a1", file: FILE, line: 2, title: TITLE, project: "api:shop", app: "shop", layer: "api", browser: null,
  status: "failed", ran: true, passedOnRetry: false, cause: "check did not match", failedSteps: [STEP.title], frameLine: 4,
  message: "Not explained by the run — the agent decides\nCause: check did not match", at: "2026-12-01T09:01:12.000Z", ...extra,
});
const run = (...rows) => ({ tests: rows, errors: [], out: "" });

test("a spoiled check failing at its line is red at its line — on the line itself or inside the same check", () => {
  assert.deepEqual(readSpoil(spoil(4), run(row())), { result: "red at its line", failedAt: `${FILE}:4`, cause: "check did not match" });
  // The answer's options span 6–9: a frame on 6 (where the call starts) proves a value spoiled on 8.
  assert.equal(readSpoil(spoil(8, "      has: { total: 99 },"), run(row({ frameLine: 6 }))).result, "red at its line");
});

test("a frame on another line, outside the spoiled line's check, is red elsewhere — and says where", () => {
  const read = readSpoil(spoil(8), run(row({ frameLine: 4 })));
  assert.deepEqual([read.result, read.why], ["red elsewhere", `check did not match at ${FILE}:4`]);
  // A frame outside the test's own span is a helper's: the step decides, and a failure before any step is elsewhere.
  assert.equal(readSpoil(spoil(4), run(row({ frameLine: 40 }))).result, "red at its line");
  assert.equal(readSpoil(spoil(4), run(row({ frameLine: null, failedSteps: [] }))).why, "check did not match at before its first step");
});

test("a spoiled check: rule whose answer failed its status first is red elsewhere — the rule never ran", () => {
  const failed = row({ frameLine: 6, message: "Not explained by the run — the agent decides\nCause: check did not match\nGET /api/orders answered 404 instead of 200" });
  const read = readSpoil(spoil(8, "      check: totalsWrong,"), run(failed));
  assert.equal(read.result, "red elsewhere");
  assert.match(read.why, /status failed before the spoiled check \(answered 404 instead of 200\)/);
  assert.equal(readSpoil(spoil(8, "      status: 201, check: totalsAddUp,"), run(failed)).result, "red at its line");
});

test("a spoiled status check of a refusal, red on its line with a 403, is red at its line; on a line checking no status it is elsewhere", () => {
  const refused = row({ cause: "sign-in or access", message: "Not a bug — the stand or its data\nCause: sign-in or access\nExpected: 200\nReceived: 403" });
  assert.equal(readSpoil(spoil(4, "    expect(answer.status, answer.says).toBe(200);"), run(refused)).result, "red at its line");
  assert.equal(readSpoil(spoil(4, "        assert answer.status == 200"), run(refused)).result, "red at its line");
  assert.equal(readSpoil(spoil(4, '    expect(answer.body, "The answer").toEqual(["spoiled"]);'), run(refused)).result, "red elsewhere");
});

test("a stand cause or a missing screenshot baseline is never the check; a pass is blind", () => {
  assert.equal(readSpoil(spoil(4), run(row({ cause: "stand unavailable" }))).result, "red elsewhere");
  assert.equal(readSpoil(spoil(4), run(row({ cause: "screenshot without a baseline" }))).result, "red elsewhere");
  assert.deepEqual(readSpoil(spoil(4), run(row({ status: "passed", cause: null, failedSteps: [], frameLine: null, message: null }))), { result: "green — blind", why: "it passes with the spoiled line" });
});

test("not run: the spoiled spec does not load (errors[] names it), the stand smoke failed, a row that never ran", () => {
  const syntax = { tests: [], errors: [{ file: FILE, line: 4, message: "SyntaxError: Unexpected token ','" }], out: "" };
  assert.deepEqual(readSpoil(spoil(4), syntax), { result: "not run", why: "the spoiled spec does not load (a syntax error) — give the whole line as written, its brackets and indentation kept" });
  const smoke = row({ id: "s1", file: "tests/smoke/stand.smoke.spec.ts", title: "The stand answers: page /", layer: "smoke", project: "smoke:shop" });
  assert.equal(readSpoil(spoil(4), run(smoke, row({ status: "skipped", ran: false, cause: null, message: null }))).why, "the app's stand smoke failed — the stand did not answer");
  // A refused sign-in (the account checks, sign-in:<app>) stops nothing: the row that did not run has its own reason.
  const signIn = row({ id: "s2", file: "tests/smoke/sign-in.smoke.spec.ts", title: "The user is signed in to the web app", layer: "smoke", project: "sign-in:shop" });
  assert.equal(readSpoil(spoil(4), run(signIn, row({ status: "skipped", ran: false, cause: null, message: null }))).why, "it did not run — test-results/verify.log says why");
  assert.equal(readSpoil(spoil(4), run(row({ status: "skipped", ran: false, cause: null, message: null }))).why, "it did not run — test-results/verify.log says why");
});

test("a spoiled line given without its indentation keeps the original's: TypeScript as before, Python still loads", async () => {
  const { spoiledLine } = await import("../../scripts/agent/spoil-reading.mjs");
  // TypeScript: indentation is only looks — the line reads the same; a text given with its own indentation stays as typed.
  assert.equal(spoiledLine("    await expect(total, \"The total\").toHaveText(\"$12\");", "await expect(total, \"The total\").toHaveText(\"$99\");"), "    await expect(total, \"The total\").toHaveText(\"$99\");");
  assert.equal(spoiledLine("    expect(a).toBe(1);", "  expect(a).toBe(2);"), "  expect(a).toBe(2);");
  // Python: the dedented `assert` would end the `with` block and break the spec; it keeps the block's indentation.
  const original = "        assert cart.total() == 12, \"The total\"";
  const spoiled = spoiledLine(original, "assert cart.total() == 99, \"The total\"");
  assert.equal(spoiled, "        assert cart.total() == 99, \"The total\"");
  const { pythonCommand } = await import("../../packs/python/scripts/pack/python/reader.mjs");
  const python = pythonCommand();
  if (!python) return;
  const { spawnSync } = await import("node:child_process");
  const spec = (line) => ["def test_total(cart):", "    with step(\"Read the total\"):", line, ""].join("\n");
  const loads = (line) => spawnSync(python[0], [...python.slice(1), "-c", "import sys; compile(sys.stdin.read(), 'spec', 'exec')"], { input: spec(line), encoding: "utf8" }).status === 0;
  assert.ok(loads(spoiled) && !loads("assert cart.total() == 99, \"The total\""));
});
