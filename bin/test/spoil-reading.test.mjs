/**
 * How verify reads a spoiled check (scripts/agent/spoil-reading.mjs) — `npm run kit:test`: red at its line, a
 * spoiled `check:` whose answer failed its status first (red elsewhere: the rule never ran), a stand cause, blind.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readSpoil } from "../../scripts/agent/spoil-reading.mjs";

const FILE = "tests/api/shop/orders/orders.api.spec.ts";
const TITLE = "TC-301 · An order's totals add up";
const lines = ["", "test(…, async () => {", "  const answer = await orders.list();", "  await answerOf(answer, { check: totalsAddUp });", "});"];
const spoil = (text) => ({ file: FILE, line: 4, text, lines, tests: [{ title: TITLE, line: 2, end: 5 }] });
const failed = (message) => ({
  tests: [{ file: FILE, name: TITLE, status: "failed", statusDetails: { message, trace: `at ${FILE}:4:5` }, steps: [] }],
});

test("a spoiled check failing at its line is red at its line", () => {
  const read = readSpoil(spoil("  await answerOf(answer, { check: totalsWrong });"), failed("Cause: product\ntotals do not add up"));
  assert.equal(read.result, "red at its line");
});

test("a spoiled check: rule whose answer failed its status first is red elsewhere — the rule never ran", () => {
  const read = readSpoil(spoil("  await answerOf(answer, { check: totalsWrong });"), failed("Cause: product\nGET /api/orders answered 404 instead of 200"));
  assert.equal(read.result, "red elsewhere");
  assert.match(read.why, /status failed before the spoiled check \(answered 404 instead of 200\)/);
});

test("a spoiled status itself failing on the status is red at its line", () => {
  const read = readSpoil(spoil("  await answerOf(answer, { status: 201, check: totalsAddUp });"), failed("Cause: product\nGET /api/orders answered 200 instead of 201"));
  assert.equal(read.result, "red at its line");
});

test("a stand cause or a missing screenshot baseline is never the check; a pass is blind", () => {
  assert.equal(readSpoil(spoil("x"), failed("Cause: stand unavailable\n503")).result, "red elsewhere");
  assert.equal(readSpoil(spoil("x"), failed("Cause: screenshot without a baseline\n")).result, "red elsewhere");
  assert.equal(readSpoil(spoil("x"), { tests: [{ file: FILE, name: TITLE, status: "passed" }] }).result, "green — blind");
});
