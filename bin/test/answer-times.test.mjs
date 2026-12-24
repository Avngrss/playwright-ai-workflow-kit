/**
 * Answer times run after run (scripts/report/answer-times.mjs) and a shuffled run's seed (scripts/run-tests.mjs) —
 * `npm run kit:test`. A request is slower than its usual over 2× the median of its last runs on this machine, with at
 * least three of them; the history keeps a bounded number of runs; the seed goes into the run summary.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { HISTORY, KEEP, keepAnswerTimes, slowerLine, slowerThanUsual } from "../../scripts/report/answer-times.mjs";
import { keepShuffleSeed, shuffleRun } from "../../scripts/run-tests.mjs";

const run = (at, answers) => ({ at, answers });

test("a request is slower than its usual only over 2× the median of its last runs, from three runs on", () => {
  const runs = [run("1", { "GET /api/orders/{id}": 300, "GET /api/cart": 40 }), run("2", { "GET /api/orders/{id}": 320 }), run("3", { "GET /api/orders/{id}": 280, "GET /api/cart": 50 })];
  const rows = [
    { where: "GET /api/orders/{id}", answers: 4, median: 900 },
    { where: "GET /api/cart", answers: 2, median: 400 },
    { where: "POST /api/orders", answers: 1, median: 5000 },
  ];
  // The cart has two runs only; the new request none.
  assert.deepEqual(slowerThanUsual(runs, rows), [{ where: "GET /api/orders/{id}", now: 900, usual: 300, runs: 3 }]);
  assert.deepEqual(slowerThanUsual(runs, [{ where: "GET /api/orders/{id}", answers: 1, median: 600 }]), [], "2× is not over 2×");
  // A fast answer twice as slow is not news: under the floor.
  const fast = [run("1", { "GET /api/cart": 20 }), run("2", { "GET /api/cart": 20 }), run("3", { "GET /api/cart": 20 })];
  assert.deepEqual(slowerThanUsual(fast, [{ where: "GET /api/cart", answers: 1, median: 60 }]), []);
  assert.match(slowerLine(slowerThanUsual(runs, rows)), /^🐌 Slower than its usual \(over 2× the median of its last runs on this machine\): GET \/api\/orders\/\{id\} 0\.9 s \(usual 0\.3 s, 3 runs\)$/);
  assert.equal(slowerLine([]), undefined);
});

test("after a run its medians join the history (the last runs only) and a slower request goes into the summary", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kit-answer-times-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "reports"));
  const summary = (startedAt, median) => {
    fs.writeFileSync(path.join(root, "reports", "run-summary.json"), JSON.stringify({ startedAt, answerTimes: [{ where: "GET /api/orders/{id}", answers: 3, median }] }));
    fs.writeFileSync(path.join(root, "reports", "run-summary.md"), "# Run\n");
  };
  for (let n = 0; n < KEEP + 2; n += 1) {
    summary(`2026-12-01T10:${String(n).padStart(2, "0")}:00.000Z`, 300);
    assert.deepEqual(keepAnswerTimes(root), []);
  }
  const history = JSON.parse(fs.readFileSync(path.join(root, HISTORY), "utf8"));
  assert.equal(history.runs.length, KEEP, "the history keeps the last runs only");
  summary("2026-12-02T10:00:00.000Z", 1200);
  assert.deepEqual(keepAnswerTimes(root), [{ where: "GET /api/orders/{id}", now: 1200, usual: 300, runs: 10 }]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "reports", "run-summary.json"), "utf8")).slowerThanUsual, [{ where: "GET /api/orders/{id}", now: 1200, usual: 300, runs: 10 }]);
  assert.match(fs.readFileSync(path.join(root, "reports", "run-summary.md"), "utf8"), /🐌 Slower than its usual .*GET \/api\/orders\/\{id\} 1\.2 s \(usual 0\.3 s, 10 runs\)/);
  // A spoiled run (verify's can-fail) adds nothing.
  process.env.AQA_SPOILED_RUN = "1";
  try {
    summary("2026-12-03T10:00:00.000Z", 300);
    assert.deepEqual(keepAnswerTimes(root), []);
  } finally {
    delete process.env.AQA_SPOILED_RUN;
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, HISTORY), "utf8")).runs.at(-1).at, "2026-12-02T10:00:00.000Z");
});

test("test:shuffle: the seed given or a new one, every layer, the seed kept in the run summary", (t) => {
  const given = shuffleRun(["4242", "--workers=2"]);
  assert.equal(given.selection.shuffle, "4242");
  assert.deepEqual(given.selection.layers, ["api", "ui", "e2e"]);
  assert.deepEqual(given.extra, ["--workers=2"]);
  const fresh = shuffleRun(["--workers=2"]);
  assert.match(fresh.selection.shuffle, /^\d+$/);
  assert.deepEqual(fresh.extra, ["--workers=2"]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kit-shuffle-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "reports"));
  fs.writeFileSync(path.join(root, "reports", "run-summary.json"), JSON.stringify({ counts: { total: 3 } }));
  fs.writeFileSync(path.join(root, "reports", "run-summary.md"), "# Run\n");
  keepShuffleSeed(root, "4242", 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "reports", "run-summary.json"), "utf8")).shuffle, { seed: "4242" });
  assert.match(fs.readFileSync(path.join(root, "reports", "run-summary.md"), "utf8"), /🔀 Shuffled order, seed 4242 — the same order again: npm run test:shuffle -- 4242/);
});
