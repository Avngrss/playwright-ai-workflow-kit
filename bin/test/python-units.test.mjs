/**
 * The Python pack's support code (packs/python/src/) — `npm run kit:test`. The pytest units in bin/test/python/ run in a
 * temp test home holding the pack's src/: sign-in state and locks, the undo ledger and the sweep, the cleanup's limits,
 * secret masking, known bugs, the visual checkpoint, reading an action's answer, and a real sign-in against a tiny local
 * app. Then the plugin's wiring in a pytest session: a known bug grey at its step and green "looks fixed" once it passes, a failed undo
 * a leftover. Last, dates and numbers "as shown" against the browser's own Intl (Node's ICU) for a few locales.
 * The venv needs Python 3.11+ (bin/test/python-home.mjs).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT, PACK, pythonHome, pytestVenv } from "./python-home.mjs";

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
const ENV = { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", AQA_RUN_ID: "", AQA_SECOND_PASS: "", AQA_SIGN_IN: "", CI: "" };

function venvOr(t) {
  const python = pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  return venv.python;
}

test("the pack's support code holds its rules (pytest units in bin/test/python/)", { timeout: 600_000 }, (t) => {
  const python = venvOr(t);
  if (!python) return;
  const dir = pythonHome("kit-python-units-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(KIT, "bin", "test", "python"), path.join(dir, "tests", "unit"), { recursive: true });
  const done = spawnSync(python, ["-m", "pytest", "tests/unit", "-q", "-p", "no:randomly"], { cwd: dir, encoding: "utf8", env: ENV });
  assert.equal(done.status, 0, `${done.stdout}\n${done.stderr}`);
});

const SPEC = `from src.fixtures.test import describe, step, test


@describe("Cart")
class TestCart:
    @test("TC-101 · Cart total includes delivery", tag="@regression")
    def test_still_failing(self):
        with step("Open the cart"):
            pass
        with step("Pay and verify the total"):
            assert 12 == 13, "Total shown"

    @test("TC-102 · Cart keeps its items", tag="@regression")
    def test_fixed(self):
        with step("Read the cart"):
            pass

    @test("TC-103 · Cart removes an item", tag="@regression")
    def test_failing_elsewhere(self):
        with step("Open the cart"):
            assert False, "The cart opened"

    @test("Cart forgets its coupon", tag="@regression")
    def test_leftover(self, cleanup):
        cleanup.add(lambda: (_ for _ in ()).throw(RuntimeError("the coupon could not be removed")))
        with step("Apply the coupon"):
            pass
`;
const KNOWN = `# Known bugs

- ticket link: https://tracker.example/issue/{id}

| Test | Layer | Ticket | Fails at step | Since |
|---|---|---|---|---|
| TC-101 | ui | SHOP-1 | Pay and verify the total | 2026-11-01 |
| TC-102 | ui | SHOP-2 | Read the cart | 2026-11-01 |
| TC-103 | ui | SHOP-3 | Pay and verify the total | 2026-11-01 |
`;

test("the plugin reads what the fixtures note: a known bug grey at its step, red elsewhere, green (looks fixed) once it passes, kept in state/; a failed undo a leftover", { timeout: 600_000 }, (t) => {
  const python = venvOr(t);
  if (!python) return;
  const dir = pythonHome("kit-python-notes-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "conftest.py"), 'pytest_plugins = ["src.reporting.plugin", "src.fixtures.reporting", "src.fixtures.api", "src.fixtures.data"]\n');
  fs.mkdirSync(path.join(dir, "specs"), { recursive: true });
  fs.writeFileSync(path.join(dir, "specs", "known-bugs.md"), KNOWN);
  const spec = "tests/ui/shop/orders/cart/cart_ui_test.py";
  fs.mkdirSync(path.join(dir, path.dirname(spec)), { recursive: true });
  fs.writeFileSync(path.join(dir, spec), SPEC);
  // The base and auth layers (pytest-playwright's) are not in this venv: the app and the role, as they would give them.
  fs.writeFileSync(path.join(dir, "tests", "conftest.py"), 'import pytest\n\n\n@pytest.fixture\ndef platform():\n    return "default"\n\n\n@pytest.fixture\ndef role():\n    return ""\n');
  const done = spawnSync(python, ["-m", "pytest", "--aqa-retries=0", "-q"], { cwd: dir, encoding: "utf8", env: ENV });
  assert.equal(done.status, 1, `${done.stdout}\n${done.stderr}`);
  const summary = JSON.parse(fs.readFileSync(path.join(dir, "reports", "run-summary.json"), "utf8"));
  const row = (name) => summary.results.find(({ id }) => id.includes(`::${name}[`));
  const shown = (name) => summary.tests.find(({ id }) => id.includes(`::${name}[`));
  assert.deepEqual([row("test_still_failing").status, row("test_still_failing").cause, row("test_still_failing").ran], ["skipped", "known bug", true]);
  assert.match(row("test_still_failing").message, /^Known bug — waiting for the fix\nCause: known bug SHOP-1\n/);
  assert.equal(shown("test_still_failing").ticket, "SHOP-1");
  assert.deepEqual([row("test_fixed").status, row("test_fixed").cause], ["passed", "known bug looks fixed"]);
  assert.match(row("test_fixed").message, /The test passed, though SHOP-2 made it fail at step "Read the cart"\./);
  assert.deepEqual([row("test_failing_elsewhere").status, row("test_failing_elsewhere").cause], ["failed", "check did not match"]);
  assert.match(row("test_failing_elsewhere").message, /Known bug SHOP-3 is at step "Pay and verify the total" — this failure is not it\./);
  assert.equal(row("test_leftover").status, "passed", "a failed undo never turns the test red");
  assert.deepEqual(summary.leftovers, ["Cart forgets its coupon"]);
  assert.equal(summary.counts.knownBugs, 1);
  assert.equal(summary.counts.looksFixed, 1);
  const fixed = JSON.parse(fs.readFileSync(path.join(dir, "state", "known-bugs-fixed.json"), "utf8"));
  assert.deepEqual(Object.keys(fixed), ["TC-102 | ui | SHOP-2 | 2026-11-01"], "the next run reads its failure at the step as the bug come back");
});

// The browser's own Intl as Node's ICU gives it; the Python pack formats the same options with Babel (CLDR).
const DISPLAY = [
  { kind: "date", locale: "en-US", zone: "UTC", value: "2026-01-05T10:30:00Z", options: { day: "numeric", month: "short", year: "numeric" } },
  { kind: "date", locale: "de-DE", zone: "Europe/Berlin", value: "2026-01-05T10:30:00Z", options: { day: "numeric", month: "short", year: "numeric" } },
  { kind: "date", locale: "en-GB", zone: "UTC", value: "2026-01-05T10:30:00Z", options: { day: "2-digit", month: "2-digit", year: "numeric" } },
  { kind: "date", locale: "fr-FR", zone: "Europe/Paris", value: "2026-01-05T10:30:00Z", options: { weekday: "long", day: "numeric", month: "long" } },
  { kind: "date", locale: "en-US", zone: "America/New_York", value: "2026-01-05T10:30:00Z", options: { hour: "numeric", minute: "2-digit" } },
  { kind: "date", locale: "de-DE", zone: "Europe/Berlin", value: "2026-01-05T10:30:00Z", options: { hour: "2-digit", minute: "2-digit" } },
  { kind: "number", locale: "en-US", value: 1234.5, options: { style: "currency", currency: "EUR" } },
  { kind: "number", locale: "de-DE", value: 1234.5, options: { style: "currency", currency: "EUR" } },
  { kind: "number", locale: "en-US", value: 0.256, options: { style: "percent" } },
  { kind: "number", locale: "de-DE", value: 1234.567, options: {} },
  { kind: "number", locale: "en-US", value: 1234.56, options: { maximumFractionDigits: 1 } },
];
const snake = (options) => Object.fromEntries(Object.entries(options).map(([key, value]) => [key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), value]));
const AS_SHOWN = `import json, sys
from src.assertions.shared import display
out = []
for case in json.loads(sys.stdin.read()):
    display.zone_and_locale_of = lambda _platform, case=case: (case.get("zone", "UTC"), case["locale"])
    show = display.date_as_shown if case["kind"] == "date" else display.number_as_shown
    out.append(show("shop", case["value"], **case["options"]))
print(json.dumps(out))
`;

test("dates and numbers as shown read as the browser's Intl reads them (R11)", { timeout: 600_000 }, (t) => {
  const python = venvOr(t);
  if (!python) return;
  const dir = pythonHome("kit-python-display-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cases = DISPLAY.map((each) => ({ ...each, options: each.kind === "number" ? snake(each.options) : each.options }));
  const done = spawnSync(python, ["-c", AS_SHOWN], { cwd: dir, encoding: "utf8", env: ENV, input: JSON.stringify(cases) });
  assert.equal(done.status, 0, done.stderr);
  const browser = DISPLAY.map(({ kind, locale, zone, value, options }) =>
    kind === "date" ? new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }).format(new Date(value)) : new Intl.NumberFormat(locale, options).format(value),
  );
  assert.deepEqual(JSON.parse(done.stdout), browser);
});
