/**
 * What moved, wired through both packs — `npm run kit:test`: a red test's failure text → the pack's needles → core's
 * scripts/report/what-moved.mjs (the TypeScript pack imports it, the Python pack runs it with node) → the verdict. A
 * temporary test home and a product repo: the product's commit removed the text the test looks for → "The product
 * changed here", its ticket named; the test changed on this machine → "The test changed". Without AQA_PRODUCT_SINCE
 * (any run but test:regression) nothing is looked at, and a check reads "Not explained by the run".
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT, PACK, pythonHome, pytestVenv } from "./python-home.mjs";

// The git commands of a test report to no listener of this machine: a global git config may send each command's
// trace2 events to a daemon (trace2.eventtarget, e.g. an AI-usage tracker) that reads the repository after the command
// ends — under load still holding the temp folder open when the test removes it (EBUSY on Windows).
for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
/** Removes a temp folder. */
const tidy = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

const SPEC = "tests/ui/shop/orders/list/list.ui.spec.ts";
const READABLE = 'Page title\nExpected: "Orders in Progress"\nReceived: "Orders in progress"';
const day = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000);
const dayOf = (date) => date.toISOString().slice(0, 10);

/** git with a fixed author and the commit's date `daysAgo` days back. */
const gitAt = (cwd, daysAgo = 0) => (...args) =>
  execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], {
    cwd,
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: day(daysAgo).toISOString(), GIT_COMMITTER_DATE: day(daysAgo).toISOString() },
  });

/** A test home in `home` (core's what-moved and its product reader, the spec committed long ago) and a product in `web-shop/`. */
function setup(home) {
  const base = path.dirname(home);
  const write = (at, file, text) => {
    fs.mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
    fs.writeFileSync(path.join(at, file), text);
  };
  for (const file of ["scripts/report/what-moved.mjs", "scripts/agent/product-since.mjs"]) write(home, file, fs.readFileSync(path.join(KIT, file), "utf8"));
  write(home, SPEC, "// the orders list's title\n");
  gitAt(home, 30)("init", "-q", "-b", "main");
  gitAt(home, 30)("add", "-A");
  gitAt(home, 30)("commit", "-q", "-m", "home");

  const product = path.join(base, "web-shop");
  write(product, "src/orders/Title.tsx", 'export const title = "Orders in Progress";\n');
  gitAt(product, 30)("init", "-q", "-b", "main");
  gitAt(product, 30)("add", "-A");
  gitAt(product, 30)("commit", "-q", "-m", "first");
  write(product, "src/orders/Title.tsx", 'export const title = "Orders in progress";\n');
  gitAt(product, 1)("commit", "-q", "-am", "SHOP-12 Rename the order states");

  const since = path.join(home, "reports", "product-since.json");
  const looked = { version: 1, apps: { shop: { since: dayOf(day(3)), sinceGreen: true, sources: [{ name: "web-shop", repo: product, folder: null, ref: "HEAD", sha: "0000000" }], keyed: [], unkeyed: [] } } };
  write(home, "reports/product-since.json", `${JSON.stringify(looked)}\n`);
  return { since, touchSpec: () => fs.appendFileSync(path.join(home, SPEC), "// changed here\n") };
}

/** The TypeScript pack's wiring, loaded as Node strips its types. */
async function tsWiring() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-moved-ts-"));
  const causesUrl = pathToFileURL(path.join(KIT, "scripts", "report", "causes.json")).href;
  const own = (name) =>
    fs.readFileSync(path.join(KIT, "src", "reporting", `${name}.ts`), "utf8").replace(/from "\.\.\/\.\.\/scripts\/report\/causes\.json";/, `from ${JSON.stringify(causesUrl)} with { type: "json" };`);
  for (const name of ["what-changed", "failure-cause"]) fs.writeFileSync(path.join(dir, `${name}.mts`), own(name));
  const [changed, cause] = await Promise.all(["what-changed", "failure-cause"].map((name) => import(pathToFileURL(path.join(dir, `${name}.mts`)).href)));
  return { dir, whatChangedOf: changed.whatChangedOf, explainFailure: cause.explainFailure };
}

test("the TypeScript pack: a product commit that removed the text → the product changed; a changed test → the test changed", async (t) => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "kit-moved-")));
  const home = path.join(base, "home");
  const ts = await tsWiring();
  const before = process.env.AQA_PRODUCT_SINCE;
  t.after(() => {
    process.env.AQA_PRODUCT_SINCE = before ?? "";
    if (before === undefined) delete process.env.AQA_PRODUCT_SINCE;
    tidy(ts.dir);
    tidy(base);
  });
  const { since, touchSpec } = setup(home);
  const verdictOf = async () => {
    const changed = await ts.whatChangedOf({ home, app: "shop", file: path.join(home, SPEC), plan: null, imports: [], readable: READABLE, raw: "" });
    return { changed, explained: ts.explainFailure({ message: READABLE, passed: false, sessionEnded: false, step: "Read the title", changed }) };
  };

  delete process.env.AQA_PRODUCT_SINCE;
  assert.equal((await verdictOf()).explained.verdict, "Not explained by the run — the agent decides", "no look at the product: the cause's own verdict");

  process.env.AQA_PRODUCT_SINCE = since;
  const product = await verdictOf();
  assert.equal(product.explained.verdict, "The product changed here — its ticket decides: a bug or intended");
  assert.equal(product.changed.product.ticket, "SHOP-12");
  assert.match(product.explained.checkByHand, /SHOP-12 changed what step "Read the title" checks: web-shop \w+ "SHOP-12 Rename the order states" \(src\/orders\/Title\.tsx\)/);

  touchSpec();
  const own = await verdictOf();
  assert.equal(own.explained.verdict, "The test changed since it last passed — check the test first");
  assert.deepEqual(own.changed.test, { commit: null, local: true, files: [SPEC] });
});

test("the Python pack: the same through node — the product changed, then the test changed", { timeout: 600_000 }, async (t) => {
  const reader = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
  const python = reader.pythonCommand(PACK);
  if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const home = fs.realpathSync.native(pythonHome("kit-moved-python-"));
  const product = path.join(path.dirname(home), "web-shop");
  t.after(() => {
    tidy(home);
    tidy(product);
  });
  // The Python test home's own files are committed too: only the spec's change is the test's.
  fs.writeFileSync(path.join(home, ".gitignore"), "__pycache__/\n.pytest_cache/\n");
  const { since, touchSpec } = setup(home);
  const script = `
import json, sys
from pathlib import Path
from src.reporting.failure_cause import FailureFacts, explain_failure
from src.reporting.what_changed import what_changed_of
readable = ${JSON.stringify(READABLE)}
changed = what_changed_of(Path.cwd(), "shop", "${SPEC}", None, readable, "")
explained = explain_failure(FailureFacts(message=readable, step="Read the title", changed=changed))
print(json.dumps({"changed": changed, "verdict": explained.verdict, "checkByHand": explained.check_by_hand}))
`;
  const run = (env) => {
    const done = spawnSync(venv.python, ["-c", script], { cwd: home, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", ...env } });
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout);
  };
  assert.equal(run({ AQA_PRODUCT_SINCE: "" }).verdict, "Not explained by the run — the agent decides", "no look at the product: the cause's own verdict");
  const changedProduct = run({ AQA_PRODUCT_SINCE: since });
  assert.equal(changedProduct.verdict, "The product changed here — its ticket decides: a bug or intended");
  assert.equal(changedProduct.changed.product.ticket, "SHOP-12");
  touchSpec();
  const changedTest = run({ AQA_PRODUCT_SINCE: since });
  assert.equal(changedTest.verdict, "The test changed since it last passed — check the test first");
  assert.deepEqual(changedTest.changed.test.files, [SPEC]);
});
