/**
 * The Python pack's runs (scripts/pack/contracts.md §Runs, §Run summary) — `npm run kit:test`. A selection reads as the
 * plugin's options the npm scripts always meant (packs/python/scripts/pack/python/run.mjs), the sign-in smoke runs
 * first in its own session, and the person's Playwright-style options are said in pytest's words. Then a small pytest
 * session (a pass, a failed check, a skip with its reason, a pass on a retry, a test's own code error, a test out of
 * time, a spec that does not load) writes reports/run-summary.json with every field the contract names.
 * The session needs Python 3.11+ and a venv with pytest and pytest-rerunfailures (bin/test/python-home.mjs).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PACK, pythonHome, pytestVenv } from "./python-home.mjs";

const { argsOf, sessionsOf, translateExtra } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "run.mjs")).href);
const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);

test("a selection reads as the plugin's projects, tags and exclusions the npm scripts always ran", () => {
  assert.deepEqual(argsOf({ layers: ["smoke", "api", "ui", "e2e"], tags: ["@smoke"], exclude: ["@wip", "@flaky"] }), [
    "--aqa-project=smoke*", "--aqa-project=api*", "--aqa-project=ui*", "--aqa-project=e2e*", "--aqa-tags=@smoke", "--aqa-exclude=@wip|@flaky",
  ]);
  assert.deepEqual(argsOf({ layers: ["ui"], browsers: ["firefox"], apps: ["shop", "crm"] }), ["--aqa-project=ui:shop", "--aqa-project=ui:crm", "--aqa-project=firefox:shop", "--aqa-project=firefox:crm"]);
  assert.deepEqual(argsOf({ layers: ["api", "ui"], feature: "orders" }), ["--aqa-project=api*", "--aqa-project=ui*", "--aqa-feature=orders"]);
  assert.deepEqual(argsOf({ lastFailed: true }), ["--lf", "--last-failed-no-failures=none"]);
});

test("the person's Playwright options are said in pytest's words; the rest pass as typed", () => {
  const typed = translateExtra(["--retries=0", "-j", "2", "-g", "menu", "--grep-invert=@wip", "--project=ui:shop", "tests/ui/shop/a/b/b_ui_test.py:12", "--headed", "-x", "--no-deps", "--repeat-each", "3"]);
  assert.deepEqual([typed.retries, typed.workers, typed.noDeps, typed.locations], [0, "2", true, ["tests/ui/shop/a/b/b_ui_test.py:12"]]);
  assert.deepEqual(typed.args, ["--aqa-tags=menu", "--aqa-exclude=@wip", "--aqa-project=ui:shop", "--headed", "-x", "--count=3"]);
  assert.deepEqual(translateExtra(["--repeat-each=5"]).args, ["--count=5"]);
});

test("a run touching more than the smoke is two sessions: the apps' sign-in smoke, then the rest without it", () => {
  const [smoke, rest] = sessionsOf({ selection: { layers: ["smoke", "api", "ui", "e2e"], apps: ["shop"] }, extra: ["tests/ui/shop/a/b/b_ui_test.py:7", "--retries=0"] });
  assert.equal(smoke.smoke, true);
  assert.deepEqual(smoke.args.filter((arg) => !arg.startsWith("-n") && arg !== "auto" && arg !== "0" && arg !== "1" && !arg.startsWith("--dist")), ["--aqa-retries=0", "--aqa-project=smoke:shop", "tests/smoke"]);
  assert.ok(rest.args.includes("--aqa-project=ui:shop") && !rest.args.includes("--aqa-project=smoke:shop"));
  assert.ok(rest.args.includes("tests/ui/shop/a/b/b_ui_test.py") && rest.args.includes("--aqa-at=tests/ui/shop/a/b/b_ui_test.py:7"));
  // The sign-in smoke alone (auth:sign-in), the second pass and --no-deps: one session.
  assert.equal(sessionsOf({ selection: { layers: ["smoke"], apps: ["shop"] }, locations: ["tests/smoke/sign_in_smoke_test.py"] }).length, 1);
  const [second] = sessionsOf({ projects: ["ui:shop"], locations: ["tests/ui/shop/a/b/b_ui_test.py:7"], workers: 1, retries: 0, secondPass: true });
  assert.deepEqual(second.args, ["-n", "0", "--aqa-retries=0", `--output=${path.join("test-results", "second-pass")}`, "--aqa-project=ui:shop", "tests/ui/shop/a/b/b_ui_test.py", "--aqa-at=tests/ui/shop/a/b/b_ui_test.py:7"]);
  assert.equal(sessionsOf({ selection: { layers: ["ui"], apps: ["shop"] }, extra: ["--no-deps"] }).length, 1);
  // test:failed: the smoke first, then pytest's last failures in every project past it.
  const [, failed] = sessionsOf({ selection: { lastFailed: true }, workers: 1 });
  assert.ok(failed.args.includes("--lf") && failed.args.includes("--aqa-project=api*") && !failed.args.some((arg) => arg.startsWith("--aqa-project=smoke")));
});

// ── The run summary of a real pytest session ──────────────────────────────────────────────────────────
const SPEC = `import pytest

from src.fixtures.test import describe, step, test
from src.reporting.steps import current

TRIES = __import__("pathlib").Path(__file__).with_name("tries.txt")


@describe("Cart")
class TestCart:
    @test("A cart shows its total", tag="@regression")
    def test_pass(self):
        with step("Open the cart"):
            assert 1 + 1 == 2, "The sum"

    @test("A cart counts its items", tag="@regression")
    def test_fail(self):
        with step("Add two items and verify the count"):
            with step("Read the count"):
                count = 1
            assert count == 2, "The item count"

    @test("A cart pays by card", tag="@regression")
    def test_skip(self):
        pytest.skip("the stand has no card payments")

    @test("A cart keeps its items", tag="@regression")
    def test_retry(self):
        tries = int(TRIES.read_text()) + 1 if TRIES.exists() else 1
        TRIES.write_text(str(tries))
        with step("Verify the items stay"):
            assert tries > 1, "The items"

    @test("A cart reads its owner", tag="@regression")
    def test_code(self):
        with step("Read the owner"):
            None.owner  # type: ignore[union-attr]

    @test("A cart answers in time", tag="@regression")
    def test_time(self):
        state = current()
        assert state is not None
        state.limit_s = 0
        with step("Wait for the answer"):
            pass
`;

test("a pytest session writes the run summary the contract names: results[] for every test, passedOnRetry, errors[]", { timeout: 600_000 }, (t) => {
  const python = pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const dir = pythonHome("kit-python-run-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = "tests/ui/shop/orders/cart/cart_ui_test.py";
  fs.mkdirSync(path.join(dir, path.dirname(spec)), { recursive: true });
  fs.writeFileSync(path.join(dir, spec), SPEC);
  fs.writeFileSync(path.join(dir, "tests/ui/shop/orders/cart/broken_ui_test.py"), "import pytest\n\n\ndef test_x(:\n    pass\n");
  const done = spawnSync(venv.python, ["-m", "pytest", "--aqa-retries=1", "-q"], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1", AQA_RUN_ID: "", AQA_SECOND_PASS: "" } });
  assert.equal(done.status, 1, `${done.stdout}\n${done.stderr}`);
  const summary = JSON.parse(fs.readFileSync(path.join(dir, "reports", "run-summary.json"), "utf8"));
  assert.equal(summary.version, 1);
  assert.ok(!Number.isNaN(Date.parse(summary.startedAt)));
  const row = (name) => summary.results.find(({ id }) => id.includes(`::${name}[`));
  const FIELDS = ["id", "file", "line", "title", "project", "app", "layer", "browser", "status", "ran", "passedOnRetry", "cause", "failedSteps", "frameLine", "message", "at"];
  for (const each of summary.results) assert.deepEqual(Object.keys(each), FIELDS);
  assert.equal(summary.results.length, 6, "every test, passes included");

  const pass = row("test_pass");
  assert.deepEqual([pass.file, pass.line, pass.title, pass.project, pass.app, pass.layer, pass.browser, pass.status, pass.ran, pass.passedOnRetry, pass.cause, pass.message], [spec, 11, "A cart shows its total", "ui", "default", "ui", null, "passed", true, false, null, null]);

  const fail = row("test_fail");
  assert.deepEqual([fail.status, fail.cause, fail.failedSteps, fail.frameLine], ["failed", "check did not match", ["Add two items and verify the count"], 21]);
  assert.match(fail.message, /^Possible bug — retest by hand\nCause: check did not match\n\nThe item count\n/);
  assert.match(fail.message, /Check by hand: Do step "Add two items and verify the count" by hand/);

  const skip = row("test_skip");
  assert.deepEqual([skip.status, skip.ran, skip.message], ["skipped", true, "the stand has no card payments"]);

  const retry = row("test_retry");
  assert.deepEqual([retry.status, retry.passedOnRetry, retry.cause, retry.message], ["passed", true, "check did not match", null]);

  assert.deepEqual([row("test_code").cause, row("test_code").failedSteps], ["test code", ["Read the owner"]]);
  assert.match(row("test_code").message, /^Not a bug — the test needs fixing\nCause: test code\n\nAttributeError: 'NoneType' object has no attribute 'owner'/);
  assert.deepEqual([row("test_time").cause, row("test_time").failedSteps], ["out of time", ["Wait for the answer"]]);
  assert.match(row("test_time").message, /The test ran out of time \(limit 0 s\)/);

  assert.deepEqual(summary.errors.map(({ file, line }) => [file, line]), [["tests/ui/shop/orders/cart/broken_ui_test.py", 4]]);
  assert.match(summary.errors[0].message, /SyntaxError/);

  // Today's summary: the counts, the tests that need a look (the retried one as unstable) and the line to give the agent.
  assert.deepEqual(summary.counts, { total: 6, passed: 1, needLook: 3, knownBugs: 0, unstable: 1, skipped: 1, slow: 0 });
  assert.deepEqual(summary.tests.map(({ title, outcome }) => [title, outcome]).sort(), [
    ["A cart answers in time", "unexpected"], ["A cart counts its items", "unexpected"], ["A cart keeps its items", "flaky"], ["A cart reads its owner", "unexpected"],
  ]);
  assert.equal(summary.tests.find(({ cause }) => cause === "out of time").secondPass, "no second pass — run without npm run (scripts/run-tests.mjs gives one)");
  assert.equal(summary.nextPath, "triage");
  const markdown = fs.readFileSync(path.join(dir, "reports", "run-summary.md"), "utf8");
  assert.match(markdown, /^# Run \d\d\/\d\d, \d\d:\d\d\n\n6 tests: 1 passed · 3 need a look · 1 unstable · 1 skipped\n/);
  assert.match(markdown, /## Possible bug — retest by hand \(1\)\n- \*\*A cart counts its items\*\* — check did not match — step "Add two items and verify the count"/);
  assert.match(markdown, /## Unstable — passed on a retry \(1\)\n- \*\*A cart keeps its items\*\* — first try: check did not match/);
  assert.match(markdown, /\*\*Next — tell the agent in this test home: triage the run reports\/run-summary\.json\*\*\n$/);
});

test("--repeat-each N runs the test N times in one session, each a row of the run summary (pytest-repeat)", { timeout: 600_000 }, (t) => {
  const python = pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const dir = pythonHome("kit-python-repeat-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = "tests/ui/shop/orders/cart/cart_ui_test.py";
  fs.mkdirSync(path.join(dir, path.dirname(spec)), { recursive: true });
  fs.writeFileSync(path.join(dir, spec), 'from src.fixtures.test import step, test\n\n\n@test("A cart shows its total", tag="@regression")\ndef test_total():\n    with step("Open the cart"):\n        assert 1 + 1 == 2, "The sum"\n');
  const typed = translateExtra([`${spec}:4`, "--repeat-each", "3", "--retries=0"]);
  const args = [`--aqa-retries=${typed.retries}`, ...typed.locations.map((at) => at.replace(/:\d+$/, "")), ...typed.locations.map((at) => `--aqa-at=${at}`), ...typed.args, "-q"];
  const done = spawnSync(venv.python, ["-m", "pytest", ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1", AQA_RUN_ID: "", AQA_SECOND_PASS: "" } });
  assert.equal(done.status, 0, `${done.stdout}\n${done.stderr}`);
  const { results } = JSON.parse(fs.readFileSync(path.join(dir, "reports", "run-summary.json"), "utf8"));
  assert.deepEqual(results.map(({ title, status, line }) => [title, status, line]), Array(3).fill(["A cart shows its total", "passed", 4]));
  assert.equal(new Set(results.map(({ id }) => id)).size, 3, "each repeat its own row");
});
