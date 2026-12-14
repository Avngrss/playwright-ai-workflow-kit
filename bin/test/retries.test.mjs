// Default retries are the stand's errors only (scripts/report/causes.json retryOn): both packs read the same patterns.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const { retryOn } = JSON.parse(fs.readFileSync(new URL("../../scripts/report/causes.json", import.meta.url), "utf8"));
const standError = new RegExp(retryOn.patterns.join("|"));

test("the stand's errors are retried: no answer, a 502–504, a dropped connection, a crashed browser", () => {
  for (const message of [
    "Could not reach https://shop.test/: getaddrinfo ENOTFOUND",
    "No answer within 20 s to GET /api/orders",
    "page.goto: net::ERR_CONNECTION_REFUSED at https://shop.test/orders",
    "GET https://shop.test/api/orders answered 503 — the stand is down or deploying",
    "apiRequestContext.get: read ECONNRESET",
    "apiRequestContext.post: socket hang up",
    "Target crashed",
    "Error: worker process exited unexpectedly (code=1)",
  ]) assert.match(message, standError, message);
});

test("a failed check, a missing element, the test's own code or a 500 are red at once", () => {
  for (const message of [
    "expect(received).toBe(expected)\nExpected: 13\nReceived: 12",
    "locator.click: Timeout 10000ms exceeded.\nwaiting for getByRole('button', { name: 'Pay' })",
    "TypeError: Cannot read properties of undefined (reading 'total')",
    "POST https://shop.test/api/orders answered 500",
    "GET /api/orders answered 502x",
  ]) assert.doesNotMatch(message, standError, message);
});

test("the counts: twice on CI, once on a machine and for a journey; the patterns are plain enough for Python's re too", () => {
  assert.deepEqual([retryOn.ci, retryOn.machine, retryOn.e2e], [2, 1, 1]);
  for (const pattern of retryOn.patterns) assert.doesNotMatch(pattern, /\(\?<|\(\?P|\\[AZz]\b|\(\?[imsx]/, pattern);
});
