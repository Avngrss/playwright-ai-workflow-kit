// The stand and the sign-in read by core: the ticket keys a commit names, the stand's older build, an account's saved
// sign-in and a test's trace as text.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";

import { ticketKeysOf } from "../../scripts/agent/product-since.mjs";
import { readTrace, tracesAt } from "../../scripts/agent/trace-read.mjs";
import { signInState } from "../../scripts/auth.mjs";
import { olderStand } from "../../scripts/report/what-moved.mjs";

const KEYS = "[A-Z][A-Z0-9]+-\\d+";
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "kit-stand-"));

test("a commit's ticket keys: the short form and a merge's branch name", () => {
  assert.deepEqual(ticketKeysOf("SHOP-12/13 Rename the total", KEYS), ["SHOP-12", "SHOP-13"]);
  assert.deepEqual(ticketKeysOf("Merge branch 'feature/SHOP-14-cart-total' into 'main'", KEYS), ["SHOP-14"]);
  assert.deepEqual(ticketKeysOf("Bump the build image", KEYS), []);
});

test("the stand runs an older build: the test's ticket or the product change merged after it", () => {
  const stand = { built: "2026-11-30T10:00:00Z", repo: "web-shop", after: [{ keys: ["SHOP-14"] }] };
  assert.deepEqual(olderStand(stand, { commit: "a1b2c3d SHOP-14 Check the new total", local: false, files: [] }, null, KEYS), { built: stand.built, tickets: ["SHOP-14"], by: "test" });
  const late = { ticket: "SHOP-12", commit: "9f8e7d6", repo: "web-shop", date: "2026-12-01", at: "2026-12-01T09:00:00Z" };
  assert.deepEqual(olderStand(stand, null, late, KEYS), { built: stand.built, tickets: ["SHOP-12"], by: "product" });
  // On the stand already, in another repo, or the stand not read: nothing.
  assert.equal(olderStand(stand, null, { ...late, at: "2026-11-29T09:00:00Z", date: "2026-11-29" }, KEYS), null);
  assert.equal(olderStand(stand, null, { ...late, repo: "shop-api" }, KEYS), null);
  assert.equal(olderStand({ error: "not reached" }, null, late, KEYS), null);
});

test("an account's sign-in: refused, saved minutes ago, or none yet", () => {
  const root = temp();
  assert.deepEqual(signInState(root, "shop", "buyer"), { refused: undefined, minutes: undefined });
  fs.mkdirSync(path.join(root, "state"));
  const session = path.join(root, "state", "shop.buyer.session.json");
  fs.writeFileSync(session, "{}");
  const now = fs.statSync(session).mtimeMs + 12 * 60_000;
  assert.deepEqual(signInState(root, "shop", "buyer", now), { refused: undefined, minutes: 12 });
  fs.writeFileSync(path.join(root, "state", "shop.buyer.failed.json"), "{}");
  assert.equal(signInState(root, "shop", "buyer", now).refused, path.join("state", "shop.buyer.failed.json"));
  assert.equal(signInState(root, "shop", "admin", now).minutes, undefined);
});

/** A zip of text files, as Playwright keeps a trace: each entry deflated or stored. */
function zipOf(file, entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text, deflate] of entries) {
    const raw = Buffer.from(text, "utf8");
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const nameBytes = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(deflate ? 8 : 0, 10);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(raw.length, 24);
    head.writeUInt16LE(nameBytes.length, 28);
    head.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    central.push(head, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([...locals, directory, end]));
}

const jsonLines = (...items) => items.map((item) => JSON.stringify(item)).join("\n");
const network = jsonLines(
  { type: "resource-snapshot", snapshot: { _monotonicTime: 1100, request: { method: "GET", url: "https://shop.test/api/cart" }, response: { status: 200 } } },
  { type: "resource-snapshot", snapshot: { _monotonicTime: 1300, request: { method: "POST", url: "https://shop.test/api/orders" }, response: { status: 500 } } },
);

test("a TypeScript trace: its steps, its requests and where it failed, fixtures hidden", () => {
  const root = temp();
  const file = path.join(root, "test-results", "cart-pays", "trace.zip");
  const steps = jsonLines(
    { type: "context-options", title: "TC-101 · Cart pays" },
    { type: "before", callId: "f1", method: "fixture", title: "fixture: page", startTime: 1000 },
    { type: "after", callId: "f1", endTime: 1050 },
    { type: "before", callId: "s1", method: "test.step", title: "Pay", startTime: 1060 },
    { type: "before", callId: "c1", parentId: "s1", method: "click", title: "Click the Pay button", startTime: 1200 },
    { type: "after", callId: "c1", endTime: 1400, error: { message: "Timeout 10000ms exceeded\n    at cart.page.ts:12" } },
    { type: "after", callId: "s1", endTime: 1460, error: { message: "Timeout 10000ms exceeded" } },
    { type: "error", message: "Error: \u001b[31mTimeout\u001b[39m 10000ms exceeded" },
  );
  zipOf(file, [
    ["test.trace", steps, true],
    ["0-trace.trace", jsonLines({ type: "console", time: 1350, messageType: "error", text: "Order failed" }), false],
    ["0-trace.network", network, true],
  ]);
  assert.deepEqual(tracesAt(path.join(root, "test-results")), [file]);
  const text = readTrace(file);
  assert.match(text, /— TC-101 · Cart pays/);
  assert.match(text, /▸ Pay \(0\.4s\)/);
  assert.match(text, /  Click the Pay button \(0\.2s\)\n\s+✗ Timeout 10000ms exceeded/);
  assert.doesNotMatch(text, /✗ Timeout 10000ms exceeded\n.*\n\s+✗ Timeout/, "the error said once, where it happened");
  assert.match(text, /→ GET \/api\/cart 200/);
  assert.match(text, /✗ → POST \/api\/orders 500/);
  assert.match(text, /! console error: Order failed/);
  assert.match(text, /Failed: Error: Timeout 10000ms exceeded/);
  assert.doesNotMatch(text, /fixture: page/);
  assert.match(readTrace(file, { all: true }), /fixture: page/);
});

test("a Python trace: the browser's own calls stand for the steps", () => {
  const root = temp();
  const file = path.join(root, "trace.zip");
  const calls = jsonLines(
    { type: "context-options", title: "" },
    { type: "before", callId: "b1", method: "goto", apiName: "page.goto", startTime: 2000 },
    { type: "after", callId: "b1", endTime: 2500 },
  );
  zipOf(file, [["trace.trace", calls, false], ["trace.network", network, false]]);
  const text = readTrace(file);
  assert.match(text, /page\.goto \(0\.5s\)/);
  assert.match(text, /POST \/api\/orders 500/);
});
