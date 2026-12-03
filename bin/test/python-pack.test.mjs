/**
 * The Python pack's test list (scripts/pack/contracts.md §Test list) — `npm run kit:test`. The list of a small Python
 * fixture home (bin/test/fixtures/pack-contract-python/home, specs in the kit's style) must equal its golden JSON, read
 * a spec at another revision from its text alone, and still list a spec that does not parse. Each test's line must be
 * the one pytest reports for it, and the tags must select as pytest markers: checked against a real
 * `pytest --collect-only` in a small venv under the OS temp folder (bin/test/python-home.mjs, made once and reused).
 * After an intended change of the list, rewrite the golden file: PACK_GOLDEN=write npm run kit:test.
 * Needs Python 3.9+ (AQA_PYTHON, or python on PATH); without it the tests skip and say so.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACK = path.join(KIT, "packs", "python");
const FIXTURES = path.join(KIT, "bin", "test", "fixtures", "pack-contract-python");
const HOME = path.join(FIXTURES, "home");
const GOLDEN = path.join(FIXTURES, "test-list.golden.json");
const MODULE = pathToFileURL(path.join(PACK, "scripts", "pack", "python.mjs")).href;
const BROKEN = "tests/ui/shop/orders/returns/returns_ui_test.py";
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
const python = pythonCommand(HOME);
const NO_PYTHON = python ? false : "no Python 3.9+ on this machine (set AQA_PYTHON) — the Python pack reads specs with it";

/** The pack's test list in the fixture home (the pack reads its test home from the working folder). */
function listIn(dir, call = "listTests()") {
  const code = `import pack from ${JSON.stringify(MODULE)}; process.stdout.write(JSON.stringify(pack.${call}, null, 2) + "\\n");`;
  const done = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: dir, encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout;
}

test("the Python test list of the fixture home equals its golden file", { skip: NO_PYTHON }, () => {
  const out = listIn(HOME);
  if (process.env.PACK_GOLDEN === "write") fs.writeFileSync(GOLDEN, out);
  assert.deepEqual(JSON.parse(out), readJson(GOLDEN));
});

test("the Python golden list holds what the contract promises: places, imports, tags, cases, role, locks, steps, checks", () => {
  const list = readJson(GOLDEN);
  assert.deepEqual([list.version, list.language], [1, "python"]);
  const spec = list.files.find(({ file }) => file.endsWith("checkout_ui_test.py"));
  assert.deepEqual([spec.layer, spec.app, spec.area, spec.feature, spec.plan, spec.caseFolder], ["ui", "shop", "orders", "checkout", "specs/shop/orders/checkout/checkout.md", "checkout"]);
  assert.deepEqual(spec.imports, ["src/fixtures/shop/test.py", "src/pages/shop/cart_page.py"]);
  const [paid, parents, built, looped] = spec.tests;
  // The test's first decorator line, the def's column, the def's last line.
  assert.deepEqual([paid.line, paid.column, paid.endLine], [13, 5, 24]);
  assert.deepEqual([paid.tags, paid.describeTags, paid.role, paid.locks, paid.scenario], [["@regression", "@smoke"], ["@regression"], "manager", ["cart-contents"], "S2"]);
  assert.deepEqual(paid.steps.map(({ title, line, endLine }) => [title, line, endLine]), [["Setup: a cart with two items", 15, 16], ["Pay and verify the total", 17, 24], ["Pay", 18, 19]]);
  // A check spans its whole statement; "expect(" in a comment is none.
  assert.deepEqual(paid.checks, [{ line: 21, endLine: 23 }, { line: 24, endLine: 24 }]);
  assert.equal(parents.title, "TC-102 · the parent's order");
  assert.deepEqual(parents.cases, [{ key: "102", written: "TC-102", url: null, dynamic: false }, { key: "103", written: "https://tms.example.com/cases/103", url: "https://tms.example.com/cases/103", dynamic: false }]);
  assert.deepEqual(built.cases.map(({ key, url, dynamic }) => ({ key, url, dynamic })), [{ key: null, url: null, dynamic: true }, { key: null, url: null, dynamic: true }]);
  assert.equal(built.quarantineReason, "the stand drops the session at midnight — plan note 4");
  assert.deepEqual([looped.title, looped.dynamicTitle, looped.describeTags, looped.role, looped.column], ["Orders of a ${CART} cart", true, [], null, 1]);
  const journey = list.files.find(({ file }) => file.endsWith("_e2e_test.py"));
  assert.deepEqual([journey.layer, journey.area, journey.feature, journey.journey, journey.plan], ["e2e", "orders", null, "repeat-order", "specs/e2e/shop/orders/repeat-order.md"]);
  // A module's describe_tags, a role over the test, an answer checked where the action runs, a poll.
  assert.deepEqual([journey.tests[0].describeTags, journey.tests[0].role, journey.tests[0].checks.length], [["@regression"], "customer", 3]);
  const look = list.files.find(({ file }) => file.endsWith("checkout_visual_ui_test.py")).tests[0];
  assert.deepEqual([look.visualCheckpoint, look.steps[0].title], [true, "Open the ${SIZE} cart"]);
});

test("a Python test declared switched off is listed: @test.skip / @test.fixme with its title; its case links read", () => {
  const history = readJson(GOLDEN).files.find(({ file }) => file.endsWith("history_api_test.py"));
  assert.equal(history.caseFolder, "7");
  assert.deepEqual(
    history.tests.map(({ title, line, endLine, declaredAs, locks, cases }) => [title, line, endLine, declaredAs, locks, cases.map(({ key }) => key)]),
    [
      ["TC-201 · the history lists the last order", 8, 15, null, ["orders"], ["201"]],
      ["TC-202 · the history pages by ten", 17, 18, "skip", ["orders"], ["202"]],
      ["TC-203 · an empty history says so", 20, 25, "fixme", ["orders"], []],
    ],
  );
  assert.deepEqual(history.tests[0].checks, [{ line: 10, endLine: 15 }]);
});

test("a Python spec that does not parse still lists: its broken line put aside, the rest read", () => {
  const returns = readJson(GOLDEN).files.find(({ file }) => file === BROKEN);
  assert.deepEqual(
    returns.tests.map(({ title, line, endLine, tags, checks }) => [title, line, endLine, tags, checks.length]),
    [
      ["TC-401 · a return is listed", 6, 10, ["@regression"], 1],
      ["TC-402 · a return can be cancelled", 12, 15, ["@regression", "@smoke"], 0],
    ],
  );
});

test("a Python spec at another revision lists from its text alone, as the file would", { skip: NO_PYTHON }, () => {
  const file = "tests/ui/shop/orders/checkout/checkout_ui_test.py";
  const text = fs.readFileSync(path.join(HOME, file), "utf8").replace(/\r?\n/g, "\r\n");
  const out = listIn(HOME, `listTests({ sources: ${JSON.stringify({ [file]: text })} })`);
  assert.deepEqual(JSON.parse(out).files, readJson(GOLDEN).files.filter((entry) => entry.file === file));
});

// ── Against pytest ────────────────────────────────────────────────────────────────────────────────
const { pythonHome, pytestVenv } = await import(pathToFileURL(path.join(KIT, "bin", "test", "python-home.mjs")).href);

// Collects the home's tests in-process and prints each item's location as pytest reports it (0-based line), after
// every selection (-m, --aqa-tags) is applied.
const COLLECT = `
import json, sys, pytest
class Locations:
    items = []
    @pytest.hookimpl(trylast=True)
    def pytest_collection_modifyitems(self, items):
        Locations.items = [[item.location[0].replace("\\\\", "/"), item.location[1] + 1, item.nodeid] for item in items]
code = pytest.main(["--collect-only", "-q", "-p", "no:cacheprovider", "--strict-markers", *sys.argv[1:]], plugins=[Locations()])
print("@@LOCATIONS@@" + json.dumps({"code": int(code), "items": Locations.items}))
`;

test("each Python test's line is the one pytest reports, and its tags select as markers (pytest --collect-only)", { skip: NO_PYTHON, timeout: 600_000 }, (t) => {
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  // The pack's own files with the fixture home over them, in a folder of its own; the spec that does not parse left out.
  const dir = pythonHome("kit-python-collect-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(HOME, dir, { recursive: true });
  fs.rmSync(path.join(dir, BROKEN));
  const collect = (...args) => {
    const done = spawnSync(venv.python, ["-c", COLLECT, ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    const line = done.stdout.split("\n").find((each) => each.startsWith("@@LOCATIONS@@"));
    assert.ok(line, `${done.stdout}\n${done.stderr}`);
    const result = JSON.parse(line.slice("@@LOCATIONS@@".length));
    assert.equal(result.code, 0, done.stdout);
    return result.items;
  };

  const items = collect();
  const listed = readJson(GOLDEN).files.filter(({ file }) => file !== BROKEN).flatMap(({ file, tests }) => tests.map(({ line, title }) => ({ file, line, title })));
  // A test runs once per project (a @cross-browser UI test in ui, firefox and webkit): one place per test.
  const places = [...new Set(items.map(([file, line]) => `${file}:${line}`))].sort();
  assert.deepEqual(places, listed.map(({ file, line }) => `${file}:${line}`).sort(), "every listed test is a pytest item at the same file and line, and no other");
  assert.deepEqual(items.filter(([, , id]) => id.includes("test_orders_of_a_cart")).map(([, , id]) => /\[(.+)\]$/.exec(id)?.[1]).sort(), ["firefox", "ui", "webkit"], "a @cross-browser UI test in each browser's project");

  // `@cross-browser` is the marker cross_browser; the plugin's --aqa-tags reads the tag as written (always with `=`: pytest
  // reads a separate `@…` argument as a file of arguments); a declared skip is still collected.
  const names = (found) => [...new Set(found.map(([, , id]) => id.split("::").at(-1).replace(/\[.*$/, "")))];
  assert.deepEqual(names(collect("-m", "cross_browser")), ["test_orders_of_a_cart"]);
  assert.deepEqual(names(collect("-m", "regression and not smoke", "--aqa-project=ui,api,e2e,smoke")).length, listed.length - 1);
  assert.deepEqual(names(collect("--aqa-tags=@visual")), ["test_cart_look"]);
  assert.ok(collect("--aqa-exclude=@flaky|@smoke").every(([, , id]) => !/test_case_built_in_code|test_total_includes_delivery/.test(id)));
});

const UNCOLLECTED = `from src.fixtures.test import describe, test


@test("Good one", tag="@regression")
def test_good():
    assert True, "Fine"


@test("Totals add up", tag="@regression")
def totals_add_up():
    assert 1 == 2, "Totals"


@describe("Orders — history")
class OrderHistory:
    @test("History lists the order", tag="@regression")
    def test_history(self):
        assert 1 == 2, "History"


@test("Checks the stock", tag="@regression")
def check_stock():
    assert True, "Stock"
`;

test("the Python test list holds only what pytest collects: pyproject's python_functions / python_classes / python_files", { skip: NO_PYTHON, timeout: 600_000 }, (t) => {
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const dir = pythonHome("kit-python-collected-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = "tests/api/shop/orders/history/history_api_test.py";
  fs.mkdirSync(path.join(dir, path.dirname(spec)), { recursive: true });
  fs.writeFileSync(path.join(dir, spec), UNCOLLECTED);
  const both = () => {
    const listed = JSON.parse(listIn(dir)).files.flatMap(({ file, tests }) => tests.map(({ line }) => `${file}:${line}`)).sort();
    const done = spawnSync(venv.python, ["-c", COLLECT], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    const line = done.stdout.split("\n").find((each) => each.startsWith("@@LOCATIONS@@"));
    assert.ok(line, `${done.stdout}\n${done.stderr}`);
    const collected = [...new Set(JSON.parse(line.slice("@@LOCATIONS@@".length)).items.map(([file, at]) => `${file}:${at}`))].sort();
    return { listed, collected };
  };
  // The pack's settings (test_ / Test): totals_add_up, OrderHistory and check_stock are never collected — nor listed.
  const pack = both();
  assert.deepEqual(pack.listed, [`${spec}:4`]);
  assert.deepEqual(pack.listed, pack.collected);
  // The home's own settings: check_ functions count too; a spec off python_files lists nothing.
  const settings = path.join(dir, "pyproject.toml");
  fs.writeFileSync(settings, fs.readFileSync(settings, "utf8").replace('python_functions = ["test_"]', 'python_functions = ["test_", "check_*"]'));
  const own = both();
  assert.deepEqual(own.listed, [`${spec}:21`, `${spec}:4`]);
  assert.deepEqual(own.listed, own.collected);
  fs.writeFileSync(settings, fs.readFileSync(settings, "utf8").replace('python_files = ["*_test.py"]', 'python_files = ["*_check.py"]'));
  assert.deepEqual(JSON.parse(listIn(dir)).files, []);
});

test("the shared project map names no language's syntax: a quarantine comment and a screenshot check in neutral words", () => {
  const map = fs.readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8");
  const rows = map.split(/\r?\n/).filter((line) => /^\| `@(wip|flaky|visual)` \|/.test(line));
  assert.equal(rows.length, 3);
  for (const row of rows) assert.doesNotMatch(row, /\/\/ |# (wip|flaky):|toHaveScreenshot|expect_screenshot/, row);
});
