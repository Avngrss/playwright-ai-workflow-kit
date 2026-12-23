/**
 * The Python pack's runs (scripts/pack/contracts.md §Runs, §Run summary) — `npm run kit:test`. A selection reads as the
 * plugin's options the npm scripts always meant (packs/python/scripts/pack/python/run.mjs), the stand smoke runs
 * first in its own session (the account checks with the rest), and the person's Playwright-style options are said in pytest's words. Then a small pytest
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

const { argsOf, sessionsOf, translateExtra, unitsOf } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "run.mjs")).href);
const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);

test("a selection reads as the plugin's projects, tags and exclusions the npm scripts always ran", () => {
  assert.deepEqual(argsOf({ layers: ["smoke", "api", "ui", "e2e"], tags: ["@smoke"], exclude: ["@wip", "@flaky"] }), [
    "--aqa-project=smoke*", "--aqa-project=api*", "--aqa-project=ui*", "--aqa-project=e2e*", "--aqa-tags=@smoke", "--aqa-exclude=@wip|@flaky",
  ]);
  assert.deepEqual(argsOf({ layers: ["ui"], browsers: ["firefox"], apps: ["shop", "crm"] }), ["--aqa-project=ui:shop", "--aqa-project=ui:crm", "--aqa-project=firefox:shop", "--aqa-project=firefox:crm"]);
  assert.deepEqual(argsOf({ layers: ["api", "ui"], feature: "orders" }), ["--aqa-project=api*", "--aqa-project=ui*", "--aqa-feature=orders"]);
  assert.deepEqual(argsOf({ lastFailed: true }), ["--aqa-last-failed"]);
});

test("the person's Playwright options are said in pytest's words; the rest pass as typed", () => {
  const typed = translateExtra(["--retries=0", "-j", "2", "-g", "menu", "--grep-invert=@wip", "--project=ui:shop", "tests/ui/shop/a/b/b_ui_test.py:12", "--headed", "-x", "--no-deps", "--repeat-each", "3"]);
  assert.deepEqual([typed.retries, typed.workers, typed.noDeps, typed.locations], [0, "2", true, ["tests/ui/shop/a/b/b_ui_test.py:12"]]);
  assert.deepEqual(typed.args, ["--aqa-tags=menu", "--aqa-exclude=@wip", "--aqa-project=ui:shop", "--headed", "-x", "--count=3"]);
  assert.deepEqual(translateExtra(["--repeat-each=5"]).args, ["--count=5"]);
});

test("a run touching more than the smoke is two sessions: the apps' stand smoke, then the rest without it", () => {
  const [smoke, rest] = sessionsOf({ selection: { layers: ["smoke", "api", "ui", "e2e"], apps: ["shop"] }, extra: ["tests/ui/shop/a/b/b_ui_test.py:7", "--retries=0"] });
  assert.equal(smoke.smoke, true);
  assert.deepEqual(smoke.args.filter((arg) => !arg.startsWith("-n") && arg !== "auto" && arg !== "0" && arg !== "1" && !arg.startsWith("--dist")), ["--aqa-retries=0", "--aqa-project=smoke:shop", "tests/smoke"]);
  assert.ok(rest.args.includes("--aqa-project=ui:shop") && !rest.args.includes("--aqa-project=smoke:shop"));
  assert.ok(rest.args.includes("tests/ui/shop/a/b/b_ui_test.py") && rest.args.includes("--aqa-at=tests/ui/shop/a/b/b_ui_test.py:7"));
  // The account checks (auth:sign-in): the stand smoke first, then the sign-in file in the app's sign-in project.
  const [stand, accounts] = sessionsOf({ selection: { layers: ["sign-in"], apps: ["shop"] }, locations: ["tests/smoke/sign_in_smoke_test.py"] });
  assert.ok(stand.smoke && stand.args.includes("--aqa-project=smoke:shop"));
  assert.ok(accounts.args.includes("--aqa-project=sign-in:shop") && accounts.args.includes("tests/smoke/sign_in_smoke_test.py") && !accounts.args.includes("--aqa-project=smoke:shop"));
  // The stand smoke alone, the second pass and --no-deps: one session.
  assert.equal(sessionsOf({ selection: { layers: ["smoke"], apps: ["shop"] } }).length, 1);
  const [second] = sessionsOf({ projects: ["ui:shop"], locations: ["tests/ui/shop/a/b/b_ui_test.py:7"], workers: 1, retries: 0, secondPass: true });
  assert.deepEqual(second.args, ["-n", "0", "--aqa-retries=0", `--output=${path.join("test-results", "second-pass")}`, "--aqa-project=ui:shop", "tests/ui/shop/a/b/b_ui_test.py", "--aqa-at=tests/ui/shop/a/b/b_ui_test.py:7"]);
  assert.equal(sessionsOf({ selection: { layers: ["ui"], apps: ["shop"] }, extra: ["--no-deps"] }).length, 1);
  // test:failed: the smoke first, then pytest's last failures in every project past it.
  const [, failed] = sessionsOf({ selection: { lastFailed: true }, workers: 1 });
  assert.ok(failed.args.includes("--aqa-last-failed") && failed.args.includes("--aqa-project=api*") && failed.args.includes("--aqa-project=sign-in*") && !failed.args.some((arg) => arg.startsWith("--aqa-project=smoke")));
});

test("an option keeps its value; what chooses tests stays out of the smoke's session, the rest goes to both", () => {
  const smokeAndRest = (extra) => {
    const [smoke, rest] = sessionsOf({ selection: { layers: ["smoke", "api", "ui", "e2e"], apps: ["shop"] }, workers: 1, extra });
    return { smoke: smoke.args.slice(2), rest: rest.args.slice(2) };
  };
  // -k checkout: the run's own selection, never the smoke's (it would select no smoke and gate nothing).
  const keyword = smokeAndRest(["-k", "checkout"]);
  assert.deepEqual(keyword.smoke, ["--aqa-project=smoke:shop", "tests/smoke"]);
  assert.deepEqual(keyword.rest.slice(-2), ["-k", "checkout"]);
  // -k checkout -x: -x to both, -k with its value to the rest only.
  const stop = smokeAndRest(["-k", "checkout", "-x"]);
  assert.deepEqual([stop.smoke, stop.rest.slice(-3)], [["--aqa-project=smoke:shop", "-x", "tests/smoke"], ["-k", "checkout", "-x"]]);
  // A browser option with its value goes to both; neither its value nor -m's reads as a path.
  const channel = smokeAndRest(["--browser-channel", "chrome", "-m", "not slow", "--base-url", "https://shop.example.com", "--maxfail", "2", "--deselect", "tests/ui/shop/a/b/b_ui_test.py::test_x"]);
  assert.deepEqual(channel.smoke, ["--aqa-project=smoke:shop", "--browser-channel", "chrome", "--base-url", "https://shop.example.com", "--maxfail", "2", "tests/smoke"]);
  assert.deepEqual(channel.rest.slice(-10), ["--browser-channel", "chrome", "-m", "not slow", "--base-url", "https://shop.example.com", "--maxfail", "2", "--deselect", "tests/ui/shop/a/b/b_ui_test.py::test_x"]);
  // The joined forms are one argument each; a path chooses tests too.
  const joined = smokeAndRest(["-kcheckout", "--tracing=on", "-o", "log_cli=true", "--count", "2", "tests/ui/shop/a/b"]);
  assert.deepEqual(joined.smoke, ["--aqa-project=smoke:shop", "--tracing=on", "-o", "log_cli=true", "--count", "2", "tests/smoke"]);
  assert.deepEqual(joined.rest.slice(-7), ["-kcheckout", "--tracing=on", "-o", "log_cli=true", "--count", "2", "tests/ui/shop/a/b"]);
  // An option's value that reads like file:line stays the option's.
  assert.deepEqual(translateExtra(["--deselect", "tests/a_test.py:3"]), { args: ["--deselect", "tests/a_test.py:3"], locations: [], retries: undefined, workers: undefined, noDeps: false, list: false });
  assert.deepEqual(unitsOf(["-p", "no:randomly", "--video", "on", "-x", "tests"]), [["-p", "no:randomly"], ["--video", "on"], ["-x"], ["tests"]]);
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
  assert.match(fail.message, /^Not explained by the run — the agent decides\nCause: check did not match\n\nThe item count\n/);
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
  assert.deepEqual(summary.counts, { total: 6, passed: 1, needLook: 3, knownBugs: 0, unstable: 1, skipped: 1, slow: 0, looksFixed: 0 });
  assert.deepEqual(summary.tests.map(({ title, outcome }) => [title, outcome]).sort(), [
    ["A cart answers in time", "unexpected"], ["A cart counts its items", "unexpected"], ["A cart keeps its items", "flaky"], ["A cart reads its owner", "unexpected"],
  ]);
  assert.equal(summary.tests.find(({ cause }) => cause === "out of time").secondPass, "no second pass — run without npm run (scripts/run-tests.mjs gives one)");
  assert.equal(summary.nextPath, "triage");
  const markdown = fs.readFileSync(path.join(dir, "reports", "run-summary.md"), "utf8");
  // No product source: the header names the app, the attention table says "not explained by the run".
  assert.match(markdown, /^# Run \d\d\/\d\d, \d\d:\d\d · default · \d+ min\n\n✅ 1 passed · ❗ 4 need attention · 1 skipped\n/);
  assert.match(markdown, /\| A cart counts its items \| check did not match — step "Add two items and verify the count" \| not explained by the run \| ask the agent \(heal \/ triage\) \|/);
  assert.match(markdown, /\| A cart keeps its items \| first try: check did not match — step "Verify the items stay" \| unstable — passed on a retry \| heal it if it repeats \|/);
  assert.match(markdown, /\nNext — tell the agent in this test home: triage the run reports\/run-summary\.json\n$/);
  assert.match(done.stdout, /need attention/, "a run without the runner prints its summary");

  // Run by the runner, a red check its second pass runs again: the second pass prints the run's summary, once.
  const first = spawnSync(venv.python, ["-m", "pytest", "-q", "-k", "test_fail", spec], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1", AQA_RUN_ID: "", AQA_SECOND_PASS: "", AQA_RUNNER: "scripts/run-tests.mjs" } });
  assert.equal(first.status, 1, `${first.stdout}\n${first.stderr}`);
  assert.doesNotMatch(first.stdout, /need attention/, "the first pass prints no summary: its second pass will");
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

// ── A serial describe and a retry ─────────────────────────────────────────────────────────────────────
const SERIAL_SPEC = `import pytest
from pathlib import Path

from src.fixtures.test import describe, test
from src.reporting.notes import note


def tries(name):
    file = Path(__file__).with_name(f"{name}.txt")
    count = int(file.read_text()) + 1 if file.exists() else 1
    file.write_text(str(count))
    return count


@describe("Checkout", mode="serial")
class TestCheckout:
    @test("Checkout fills the address", tag="@regression")
    def test_address(self):
        assert 1 == 2, "The address"

    @test("Checkout pays", tag="@regression")
    def test_pay(self):
        assert True, "Paid"


@describe("Wishlist", mode="serial")
class TestWishlist:
    @test("Wishlist adds an item", tag="@regression")
    def test_add(self):
        assert tries("wishlist") > 1, "The item"

    @test("Wishlist shows the item", tag="@regression")
    def test_show(self):
        assert True, "Shown"


@pytest.fixture
def undo_once(request):
    yield
    marker = Path(__file__).with_name("undone.txt")
    if not marker.exists():
        marker.write_text("1")
        note(request.node, "cleanup-failed", "DELETE /orders/7 answered 500")


@test("An order is removed", tag="@regression")
def test_remove(undo_once):
    assert tries("order") > 1, "The order"
`;

function serialSession(t, retries) {
  const python = pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const dir = pythonHome("kit-python-serial-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = "tests/ui/shop/orders/checkout/checkout_ui_test.py";
  fs.mkdirSync(path.join(dir, path.dirname(spec)), { recursive: true });
  fs.writeFileSync(path.join(dir, spec), SERIAL_SPEC);
  const done = spawnSync(venv.python, ["-m", "pytest", `--aqa-retries=${retries}`, "-q", spec], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1", AQA_RUN_ID: "", AQA_SECOND_PASS: "" } });
  const summary = JSON.parse(fs.readFileSync(path.join(dir, "reports", "run-summary.json"), "utf8"));
  const row = (name) => summary.results.find(({ id }) => id.includes(`::${name}[`));
  return { done, summary, row, output: `${done.stdout}\n${done.stderr}` };
}

for (const retries of [0, 1]) {
  test(`a serial describe after its failed test (retries ${retries}): the rest not run, no error; a retry that passes runs the rest`, { timeout: 600_000 }, (t) => {
    const { done, summary, row, output } = serialSession(t, retries) ?? {};
    if (!done) return undefined;
    assert.equal(done.status, 1, output);
    assert.doesNotMatch(output, /INTERNALERROR|\d+ error/, output);
    const address = row("test_address");
    assert.deepEqual([address.status, address.cause], ["failed", "check did not match"]);
    const pay = row("test_pay");
    assert.deepEqual([pay.status, pay.ran, pay.cause, pay.message], ["skipped", false, null, "not run: an earlier test of its serial describe failed"]);
    if (retries === 0) {
      assert.deepEqual([row("test_add").status, row("test_show").status], ["failed", "skipped"]);
      return undefined;
    }
    // The retried try is not the describe's failure: its retry runs, and so do the tests after it.
    assert.deepEqual([row("test_add").status, row("test_add").passedOnRetry, row("test_show").status], ["passed", true, "passed"]);
    // An undo that failed on the first try stays a leftover after the retry passed.
    assert.deepEqual(summary.leftovers, ["An order is removed"]);
    return undefined;
  });
}

test("test:failed runs only the last failures that are tests now: a stale id alone runs nothing, never everything", { timeout: 600_000 }, (t) => {
  const python = pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const dir = pythonHome("kit-python-failed-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = "tests/ui/shop/orders/cart/cart_ui_test.py";
  fs.mkdirSync(path.join(dir, path.dirname(spec)), { recursive: true });
  fs.writeFileSync(path.join(dir, spec), 'from src.fixtures.test import test\n\n\n@test("A cart shows its total", tag="@regression")\ndef test_total():\n    assert True, "The total"\n\n\n@test("A cart counts its items", tag="@regression")\ndef test_count():\n    assert True, "The count"\n');
  const cache = path.join(dir, ".pytest_cache", "v", "cache");
  fs.mkdirSync(cache, { recursive: true });
  const failed = (ids) => fs.writeFileSync(path.join(cache, "lastfailed"), JSON.stringify(Object.fromEntries(ids.map((id) => [id, true]))));
  const env = { ...process.env, PYTHONUTF8: "1", AQA_RUN_ID: "", AQA_SECOND_PASS: "", AQA_PYTHON: venv.python };
  const run = () => spawnSync(venv.python, ["-m", "pytest", ...argsOf({ lastFailed: true }), "-q"], { cwd: dir, encoding: "utf8", env });
  const count = () => {
    const code = `import { lastFailed } from ${JSON.stringify(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "run.mjs")).href)}; process.stdout.write(String(lastFailed()));`;
    return Number(spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: dir, encoding: "utf8", env }).stdout);
  };

  // The test renamed since (its old id in pytest's cache): nothing runs, and core hears there is nothing to rerun.
  failed([`${spec}::test_old_name[ui]`]);
  const stale = run();
  assert.equal(stale.status, 5, `${stale.stdout}\n${stale.stderr}`);
  assert.match(stale.stdout, /nothing to rerun/);
  assert.equal(count(), 0);
  // One of them still a test: it runs alone.
  failed([`${spec}::test_old_name[ui]`, `${spec}::test_count[ui]`]);
  const one = run();
  assert.equal(one.status, 0, `${one.stdout}\n${one.stderr}`);
  const { results } = JSON.parse(fs.readFileSync(path.join(dir, "reports", "run-summary.json"), "utf8"));
  assert.deepEqual(results.map(({ title }) => title), ["A cart counts its items"]);
  assert.equal(count(), 1);
});
