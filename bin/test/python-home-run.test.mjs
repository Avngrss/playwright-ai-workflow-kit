/**
 * The Python pack as a test home runs it — `npm run kit:test`. Two things the unit tests never reach: pyright over the
 * pack's src/, tests/ and conftest with every package a home's .venv holds (the pack's [tool.pyright] settings; a type
 * error there fails every home's gate), and a real UI test through the pack's whole fixture chain — pytest-playwright's
 * browser, the page fixture and its teardown — for a test listed in specs/known-bugs.md, on a local page: grey while it
 * fails at its step, its screen kept for the ticket. Both run in the venv of bin/test/python-home.mjs (homeVenv);
 * without Python they skip and say so, the browser test also without this Playwright's Chromium.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { homeVenv, KIT, PACK } from "./python-home.mjs";

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
const ENV = { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", AQA_RUN_ID: "", AQA_SECOND_PASS: "", AQA_SIGN_IN: "", CI: "" };

function venvOr(t) {
  const python = pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = homeVenv(python);
  if (!venv.python) return t.skip(venv.why);
  return venv.python;
}

const temp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
};

test("pyright passes the pack's src/, tests/ and conftest with a home's packages", { timeout: 600_000 }, (t) => {
  const python = venvOr(t);
  if (!python) return;
  const dir = temp(t, "kit-python-types-");
  for (const part of ["src", "tests"]) fs.cpSync(path.join(PACK, part), path.join(dir, part), { recursive: true });
  fs.copyFileSync(path.join(PACK, "conftest.py"), path.join(dir, "conftest.py"));
  // The pack's own settings, its venv this one (a home's is .venv beside it).
  const venv = path.dirname(path.dirname(python));
  const pyproject = fs
    .readFileSync(path.join(PACK, "pyproject.toml"), "utf8")
    .replace(/^venvPath = .*$/m, `venvPath = ${JSON.stringify(path.dirname(venv))}`)
    .replace(/^venv = .*$/m, `venv = ${JSON.stringify(path.basename(venv))}`);
  fs.writeFileSync(path.join(dir, "pyproject.toml"), pyproject);
  // The pyright a home's package.json gets (the pack's manifest).
  const version = /^devDependency: pyright@(.+)$/m.exec(fs.readFileSync(path.join(PACK, "scripts", "pack", "python.files"), "utf8"))?.[1];
  assert.ok(version, "the pack's manifest names its pyright");
  const done = spawnSync(`npx --yes pyright@${version}`, { cwd: dir, encoding: "utf8", shell: true, timeout: 480_000 });
  assert.equal(done.status, 0, `${done.stdout}\n${done.stderr}`);
});

const SPEC = `from playwright.sync_api import Page

from src.fixtures.shop.test import describe, step, test


@describe("Cart — Total")
class TestTotal:
    @test("The cart shows its total", tag="@regression")
    def test_total(self, page: Page) -> None:
        with step("Open the cart and read the total"):
            page.goto("/")
            assert page.locator("#total").inner_text() == "12.50", "The total"
`;

/** Every file under dir whose text holds the words. */
const holding = (dir, words) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { recursive: true }).filter((file) => file.endsWith(".json") && fs.readFileSync(path.join(dir, file), "utf8").includes(words))
    : [];

test("a known bug's UI test runs the pack's fixtures through their teardown: grey at its step, the run green, its screen kept", { timeout: 600_000 }, async (t) => {
  const python = venvOr(t);
  if (!python) return;
  const browser = spawnSync(python, ["-c", "from playwright.sync_api import sync_playwright\nwith sync_playwright() as p: p.chromium.launch().close()"], { encoding: "utf8" });
  if (browser.status !== 0) return t.skip(`no Chromium for this Playwright: ${(browser.stderr.trim().split("\n").at(-1) ?? "").slice(0, 200)}`);
  const dir = temp(t, "kit-python-page-");
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  // A home as the installer lays it out: core's scripts and the pack's, its src/, conftest and pyproject, the map with one UI app.
  fs.cpSync(path.join(KIT, "scripts"), path.join(dir, "scripts"), { recursive: true });
  fs.cpSync(path.join(PACK, "scripts"), path.join(dir, "scripts"), { recursive: true });
  fs.cpSync(path.join(PACK, "src"), path.join(dir, "src"), { recursive: true });
  for (const file of ["conftest.py", "pyproject.toml"]) fs.copyFileSync(path.join(PACK, file), path.join(dir, file));
  put("package.json", JSON.stringify({ name: "page-home", private: true, kit: { language: "python" } }));
  put(
    "specs/project-map.md",
    fs
      .readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/^\| default \| default-ui \|.*\n\| default \| default-api \|.*$/m, "| shop | shop-web | UI | `UI_BASE_URL` | — | |"),
  );
  put("specs/known-bugs.md", fs.readFileSync(path.join(KIT, "specs", "known-bugs.md"), "utf8"));
  put("site/index.html", "<!doctype html><title>Shop</title><h1>Cart</h1><p id='total'>12.00</p>");
  const node = (script, ...args) => spawnSync(process.execPath, [path.join(dir, "scripts", "agent", script), ...args], { cwd: dir, encoding: "utf8" });
  assert.equal(node("add-app.mjs", "shop").status, 0);
  put("tests/ui/shop/cart/total/total_ui_test.py", SPEC);
  const added = node("known-bugs.mjs", "add", "The cart shows its total", "--ticket", "SHOP-7", "--step", "Open the cart and read the total", "--layer", "ui");
  assert.equal(added.status, 0, added.stdout + added.stderr);

  // The local page, served by the venv's Python.
  const port = 41000 + Math.floor(Math.random() * 2000);
  put(".env", `UI_BASE_URL=http://127.0.0.1:${port}\n`);
  const server = spawn(python, ["-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", path.join(dir, "site")], { stdio: "ignore" });
  t.after(() => server.kill());
  for (let tries = 0; tries < 50; tries += 1) {
    if ((await fetch(`http://127.0.0.1:${port}/`).catch(() => null))?.ok) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  const run = spawnSync(python, ["-m", "pytest", "tests/ui/shop", "--aqa-project=ui:shop", "-p", "no:cacheprovider", "-q"], { cwd: dir, encoding: "utf8", env: ENV, timeout: 300_000 });
  const said = `${run.stdout}\n${run.stderr}`;
  assert.equal(run.status, 0, said);
  const summary = JSON.parse(fs.readFileSync(path.join(dir, "reports", "run-summary.json"), "utf8"));
  assert.deepEqual(
    summary.tests.map(({ title, outcome, cause }) => ({ title, outcome, cause })),
    [{ title: "The cart shows its total", outcome: "expected", cause: "known bug" }],
    said,
  );
  assert.equal(summary.counts.knownBugs, 1);
  assert.ok(holding(path.join(dir, "reports"), "Known bug — the screen 1").length, "the known bug's screen is in the report");
});
