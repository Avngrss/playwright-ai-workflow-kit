/**
 * When the undo journal stops trying an undo (src/setup/undo-ledger.ts) — `npm run kit:test`: an undo the stand
 * keeps refusing (409, 405…) is tried by at most three sweeps or until it is a day old, a PUT or PATCH older than
 * a day is never sent, and an undo given up is closed like a done one (its file can be removed).
 * The .ts module has no imports: its types are stripped and it is loaded as is.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { test } from "node:test";

const source = fs.readFileSync(path.resolve(import.meta.dirname, "..", "..", "src", "setup", "undo-ledger.ts"), "utf8");
const { readLedger, staleUnsent, giveUpAfter, UNDO_MAX_ATTEMPTS } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(source))}`);

const HOUR = 60 * 60_000;
const now = Date.UTC(2026, 0, 2, 12);
const entry = (id, method = "DELETE", age = HOUR) => ({ id, method, at: now - age, path: `orders/${id}`, label: `order ${id}` });
const lines = (...records) => records.map((record) => JSON.stringify(record)).join("\n");

test("failed sends are counted per undo, and a done or given-up undo is closed", () => {
  const text = lines({ open: entry("a") }, { open: entry("b") }, { open: entry("c") }, { attempt: "a" }, { attempt: "a" }, { attempt: "b" }, { gaveUp: "b" }, { done: "c" });
  assert.deepEqual(
    readLedger(text).map(({ entry: { id }, attempts }) => [id, attempts]),
    [["a", 2]],
  );
  assert.deepEqual(readLedger(lines({ open: entry("d") }, { attempt: "d" }, { gaveUp: "d" })), [], "a file of closed undos holds nothing open");
});

test("an undo refused three times is given up, not replayed by every later sweep", () => {
  assert.equal(giveUpAfter(1, now - HOUR, now), false);
  assert.equal(giveUpAfter(UNDO_MAX_ATTEMPTS - 1, now - HOUR, now), false);
  assert.equal(giveUpAfter(UNDO_MAX_ATTEMPTS, now - HOUR, now), true);
});

test("an undo failing once more than a day old is given up at once", () => {
  assert.equal(giveUpAfter(1, now - 25 * HOUR, now), true);
  assert.equal(giveUpAfter(0, now - 25 * HOUR, now), true, "an unreachable app counts no attempt, but the age still ends it");
});

test("a PUT or PATCH older than a day is not sent; a DELETE still is", () => {
  assert.equal(staleUnsent(entry("p", "PUT", 25 * HOUR), now), true);
  assert.equal(staleUnsent(entry("q", "PATCH", 25 * HOUR), now), true);
  assert.equal(staleUnsent(entry("r", "PUT", 2 * HOUR), now), false);
  assert.equal(staleUnsent(entry("s", "DELETE", 25 * HOUR), now), false);
});
