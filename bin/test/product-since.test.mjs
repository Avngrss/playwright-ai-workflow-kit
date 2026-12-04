/**
 * The product looked at — `npm run kit:test`: the map's `product source:` lines (core's reader), `npm run
 * product:changes`, test:regression's look before the run and its last green day (scripts/run-tests.mjs), what moved
 * under a red test (scripts/report/what-moved.mjs), the gate's "product looked at" rule and case:texts reading the
 * map, a remote that wants a login read as not read. The product is a temporary git repo cloned from a bare origin
 * next to the test home.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lastGreenDays, mergesOfSources, productSourcesOf, ticketKeyPattern } from "../../scripts/agent/product-since.mjs";
import { whatMoved, searchNeedles } from "../../scripts/report/what-moved.mjs";
import { afterRegression, lookAtProduct } from "../../scripts/run-tests.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// The git commands of a test report to no listener of this machine: a global git config may send each command's
// trace2 events to a daemon (trace2.eventtarget, e.g. an AI-usage tracker) that reads the repository after the command
// ends — under load still holding the temp folder open when the test removes it (EBUSY on Windows).
for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
const PLAN = "specs/shop/sales/orders/orders.md";
const withoutCi = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !["CI", "GITHUB_ACTIONS", "AQA_PRODUCT_SINCE"].includes(name)));
const gitAt = (cwd) => (...args) => execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd, stdio: "pipe", encoding: "utf8" });

/** A folder holding a test home (`home/`, git on main) and a product (`web-shop/`, a clone of `web-shop.git`). */
function setup(t, { source = "product source: ../web-shop src" } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kit-product-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const dir = path.join(base, "home");
  const write = (file, text, at = dir) => {
    fs.mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
    fs.writeFileSync(path.join(at, file), text);
  };
  const map = fs
    .readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace("| default | default-ui | UI |", "| shop | shop-web | UI |")
    .replace("| default | default-api | API |", "| shop | shop-api | API |")
    .replace("```app-wide\n", `\`\`\`app-wide\nplatform: shop\n${source ? `${source}\n` : ""}`);
  write("specs/project-map.md", map);
  write("specs/known-bugs.md", "# Known bugs\n\n- ticket link: https://tracker.example/browse/SHOP-{id}\n");
  const git = gitAt(dir);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "home");

  // The product: work in `work/`, pushed to the bare origin, read through its clone `web-shop/`.
  const work = path.join(base, "work");
  fs.mkdirSync(work);
  const inWork = gitAt(work);
  inWork("init", "-q", "-b", "main");
  write("src/orders.js", 'export const title = "Your orders";\n', work);
  write("README.md", "The shop\n", work);
  inWork("add", "-A");
  inWork("commit", "-q", "-m", "first");
  const productCommit = (file, text, subject) => {
    write(file, text, work);
    inWork("add", "-A");
    inWork("commit", "-q", "-m", subject);
    inWork("push", "-q", "origin", "main");
  };
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", path.join(base, "web-shop.git")]);
  inWork("remote", "add", "origin", path.join(base, "web-shop.git"));
  inWork("push", "-q", "origin", "main");
  execFileSync("git", ["clone", "-q", path.join(base, "web-shop.git"), path.join(base, "web-shop")]);
  productCommit("src/orders.js", 'export const title = "Your orders";\nexport const save = "Save order";\n', "SHOP-12 The order is saved by its own button");
  productCommit("src/orders.test.js", 'test("Cancel order");\n', "SHOP-13 a test of the cancel");
  productCommit("README.md", "The shop, again\n", "Tidy the readme");

  const node = (script, args = [], env = withoutCi()) => {
    const done = spawnSync(process.execPath, [path.join(KIT, script), ...args], { cwd: dir, encoding: "utf8", env });
    return { status: done.status, out: `${done.stdout}${done.stderr}`.replace(/\r\n/g, "\n") };
  };
  return { base, dir, write, git, node, productCommit, read: (file) => fs.readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n") };
}

test("the map's product source lines: the repo from the test home, the folder, the default branch; ticket keys from the tracker link", (t) => {
  const { base, dir, write } = setup(t, { source: "product source: ../web-shop src\nproduct source: ../shop-api . origin/release" });
  assert.deepEqual(productSourcesOf(dir, "shop"), [
    { repo: path.join(base, "web-shop"), folder: "src", ref: "origin/HEAD", name: "web-shop" },
    { repo: path.join(base, "shop-api"), folder: undefined, ref: "origin/release", name: "shop-api" },
  ]);
  assert.equal(ticketKeyPattern(dir), "(?:SHOP)-\\d+");
  write("specs/known-bugs.md", "# Known bugs\n\n- ticket link: https://tracker.example/issue/{id}\n");
  assert.equal(ticketKeyPattern(dir), "[A-Z][A-Z0-9]+-\\d+", "no key in the link: any ABC-123");
});

test("merges since a day: read at the default branch after a fetch, never the working tree; grouped by ticket, in the source's folder", (t) => {
  const { base, dir } = setup(t);
  // The clone's working tree and local branch stay behind: only the fetch brings the pushed commits.
  const merges = mergesOfSources(productSourcesOf(dir, "shop"), "2000-01-01", { keyPattern: ticketKeyPattern(dir) });
  assert.equal(merges.sources[0].fetched, true);
  assert.equal(merges.sources[0].ref, "origin/HEAD");
  assert.deepEqual(merges.keyed.map(({ key, count, repos }) => [key, count, repos]).sort(), [["SHOP-12", 1, ["web-shop"]], ["SHOP-13", 1, ["web-shop"]]]);
  assert.deepEqual(merges.unkeyed.map(({ subject }) => subject), ["first"], "README.md is outside src/: only src/ commits");
  assert.equal(fs.readFileSync(path.join(base, "web-shop", "src", "orders.js"), "utf8").includes("Save order"), false);
});

test("product:changes appends one block per look; a source not on this machine is one line, never a failure", (t) => {
  const { dir, node, read, write } = setup(t);
  assert.equal(node("scripts/agent/product-changes.mjs", ["shop"]).status, 1, "no green run, no earlier look: --since asked");
  const done = node("scripts/agent/product-changes.mjs", ["shop", "--since", "2000-01-01"]);
  assert.equal(done.status, 0, done.out);
  const log = read("state/product-changes/shop.md");
  assert.match(log, /^## \d{4}-\d{2}-\d{2} — since 2000-01-01: SHOP-1[23], SHOP-1[23]$/m);
  assert.match(log, /^- SHOP-12 — SHOP-12 The order is saved by its own button \(1 commit, latest \d{4}-\d{2}-\d{2}; web-shop\) · on the stand: \?$/m);
  assert.match(log, /^- no ticket key — first \(1 commit, /m);

  fs.writeFileSync(path.join(dir, "state", "last-green.json"), JSON.stringify({ shop: "2000-01-02" }));
  const again = node("scripts/agent/product-changes.mjs", ["shop"]);
  assert.match(again.out, /— since 2000-01-02:/, "the last green run is the day looked from");
  assert.equal(read("state/product-changes/shop.md").match(/^## /gm).length, 2);

  write("specs/project-map.md", read("specs/project-map.md").replace("product source: ../web-shop src", "product source: ../web-gone src"));
  const gone = node("scripts/agent/product-changes.mjs", ["shop"]);
  assert.equal(gone.status, 0, gone.out);
  assert.match(gone.out, /^web-gone: not read — no repo at .*$/m);
  assert.match(gone.out, /Nothing written .*`- Product source: none — <why>`/);
  assert.equal(read("state/product-changes/shop.md").match(/^## /gm).length, 2);
});

test("a product remote that wants a login: git never waits for one — the source reads not read", async (t) => {
  const { base, node } = setup(t);
  // A remote answering every request with 401, in a process of its own (the script under test blocks this one).
  const server = spawn(process.execPath, ["-e", 'require("http").createServer((q, s) => { s.writeHead(401, { "WWW-Authenticate": "Basic realm=shop" }); s.end(); }).listen(0, "127.0.0.1", function () { console.log(this.address().port); });'], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  const port = await new Promise((resolve) => server.stdout.once("data", (chunk) => resolve(String(chunk).trim())));
  gitAt(path.join(base, "web-shop"))("remote", "set-url", "origin", `http://127.0.0.1:${port}/web-shop.git`);
  // No credential helper of this machine answers for it: an empty global config, no system one.
  fs.writeFileSync(path.join(base, "empty.gitconfig"), "");
  const env = { ...withoutCi(), GIT_CONFIG_GLOBAL: path.join(base, "empty.gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  const started = Date.now();
  const done = node("scripts/agent/product-changes.mjs", ["shop", "--since", "2000-01-01"], env);
  assert.equal(done.status, 0, done.out);
  assert.match(done.out, /^web-shop: not read — git: the remote asks for a login and git here never prompts/m);
  assert.ok(Date.now() - started < 25_000, "no wait for a prompt");
});

test("test:regression looks at the product first (reports/product-since.json); only a full green run is the last green day", async (t) => {
  const { dir, write, read } = setup(t);
  write("specs/project-map.md", read("specs/project-map.md").replace("| shop | shop-api | API |", "| shop | shop-api | API |\n| crm | crm-web | UI |"));
  const file = await lookAtProduct(dir, ["shop", "crm"]);
  assert.equal(file, path.join(dir, "reports", "product-since.json"));
  const since = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(since.version, 1);
  assert.deepEqual(Object.keys(since.apps), ["shop"], "crm has no product source: left out");
  assert.equal(since.apps.shop.sinceGreen, false, "no green run kept: 7 days back");
  assert.deepEqual(since.apps.shop.sources.map(({ name, folder, ref }) => [name, folder, ref]), [["web-shop", "src", "origin/HEAD"]]);
  assert.deepEqual(since.apps.shop.keyed.map(({ key }) => key).sort(), ["SHOP-12", "SHOP-13"]);

  assert.equal(await afterRegression(dir, { rest: ["--grep", "cart"], status: 0, apps: ["shop"] }), false, "a selection is not a full run");
  assert.equal(await afterRegression(dir, { rest: [], status: 1, apps: ["shop"] }), false, "red");
  assert.deepEqual(lastGreenDays(dir), {});
  assert.equal(await afterRegression(dir, { rest: [], status: 0, apps: ["shop"] }), true);
  assert.match(lastGreenDays(dir).shop, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, "the moment the green run started");
  assert.equal((await lookAtProduct(dir, ["shop"])) !== undefined, true);
  const green = JSON.parse(fs.readFileSync(file, "utf8")).apps.shop;
  assert.deepEqual([green.sinceGreen, green.since, green.sinceAt], [true, lastGreenDays(dir).shop.slice(0, 10), lastGreenDays(dir).shop]);

  write("specs/project-map.md", read("specs/project-map.md").replace("product source: ../web-shop src", "product source: ../web-gone src"));
  assert.equal(await lookAtProduct(dir, ["shop"]), undefined, "nothing readable: no file, no failure");
  assert.equal(fs.existsSync(file), false);
});

test("since: a bare day from its start (git alone reads it at the current clock time), a green run's moment as it is", (t) => {
  const { base, dir, write } = setup(t);
  const work = path.join(base, "work");
  const two = (n) => String(n).padStart(2, "0");
  const now = new Date();
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  // Two product commits today, just after midnight: before and after a green run that started at 00:02.
  const dated = (file, subject, time) => {
    write(file, `${subject}\n`, work);
    const env = { ...process.env, GIT_AUTHOR_DATE: `${day}T${time}`, GIT_COMMITTER_DATE: `${day}T${time}` };
    const run = (...args) => execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd: work, stdio: "pipe", env });
    run("add", "-A");
    run("commit", "-q", "-m", subject);
    run("push", "-q", "origin", "main");
  };
  dated("src/early.js", "SHOP-20 early", "00:01:00");
  dated("src/late.js", "SHOP-21 late", "00:03:00");
  const sources = productSourcesOf(dir, "shop");
  const keys = (since) => mergesOfSources(sources, since).keyed.map(({ key }) => key).filter((key) => key >= "SHOP-20").sort();
  assert.deepEqual(keys(day), ["SHOP-20", "SHOP-21"], "the whole day");
  assert.deepEqual(keys(`${day}T00:02:00`), ["SHOP-21"], "only what came after the green run started");
});

test("what moved under a red test: the test or its imports, a product commit naming a needle, or searched and nothing found", async (t) => {
  const { dir, write, git } = setup(t);
  write("tests/ui/shop/sales/orders/orders.ui.spec.ts", "import { OrdersPage } from 'src/pages/shop/orders.page';\n");
  write("src/pages/shop/orders.page.ts", "export class OrdersPage {}\n");
  git("add", "-A");
  git("commit", "-q", "-m", "tests");
  const sources = productSourcesOf(dir, "shop").map((source) => ({ ...source, ref: "origin/HEAD" }));
  const one = { home: dir, file: "tests/ui/shop/sales/orders/orders.ui.spec.ts", plan: PLAN, imports: ["src/pages/shop/orders.page.ts"], sources, keyPattern: ticketKeyPattern(dir) };
  // The clone learns the pushed commits by a fetch, as test:regression's look does before the run.
  mergesOfSources(sources, "2000-01-01");

  const found = whatMoved({ ...one, since: "2000-01-01", needles: { texts: ["Save order", "Cancel order"], testIds: [], apiPaths: ["/api/orders/42"] } });
  assert.equal(found.searched, true);
  assert.equal(found.product.ticket, "SHOP-12");
  assert.equal(found.product.needle, "Save order");
  assert.deepEqual(found.product.files, ["src/orders.js"], "a test file alone never counts (Cancel order)");
  assert.match(found.test.commit, /tests$/, "the spec was committed since that day");
  // A reformat (whitespace, blank lines) committed and edited locally is no change of the test.
  write("tests/ui/shop/sales/orders/orders.ui.spec.ts", "import { OrdersPage }  from 'src/pages/shop/orders.page';\n\n");
  git("commit", "-q", "-am", "reformat");
  write("src/pages/shop/orders.page.ts", "export class OrdersPage  {}\n\n");
  assert.match(whatMoved({ ...one, since: "2000-01-01", needles: {} }).test.commit, /tests$/, "the newest change that is more than whitespace");
  git("checkout", "-q", "--", "src/pages/shop/orders.page.ts");

  const later = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  assert.deepEqual(whatMoved({ ...one, since: later, needles: { texts: ["Nowhere at all"] } }), { since: later, sources: ["web-shop"], test: null, product: null, searched: true });
  assert.equal(whatMoved({ ...one, since: later, needles: {} }).searched, false);
  write("src/pages/shop/orders.page.ts", "export class OrdersPage { changed = true }\n");
  assert.deepEqual(whatMoved({ ...one, since: later, needles: {} }).test, { commit: null, local: true, files: ["src/pages/shop/orders.page.ts"] });

  assert.deepEqual(searchNeedles({ texts: ["Save", "Your orders", "42"], testIds: ["order-row"], apiPaths: ["/api/orders/42/notes?x=1", "/api/7"] }), ['"Save"', "Your orders", "order-row", "/notes"]);
  assert.deepEqual(searchNeedles({ texts: ["Checkout"], testIds: ["checkout-total"] }), ['"Checkout"', "checkout-total"], "a single word quoted at any length: bare, a CheckoutForm refactor would match");

  // The JSON filter a pack not in Node calls, reading reports/product-since.json.
  await lookAtProduct(dir, ["shop"]);
  const request = JSON.stringify({ home: dir, tests: [{ id: "a", app: "shop", file: one.file, plan: PLAN, imports: [], needles: { texts: ["Save order"] } }, { id: "b", app: "crm", file: one.file, needles: {} }] });
  const filter = spawnSync(process.execPath, [path.join(KIT, "scripts", "report", "what-moved.mjs")], { cwd: dir, input: request, encoding: "utf8", env: withoutCi() });
  assert.equal(filter.status, 0, filter.stderr);
  const [a, b] = JSON.parse(filter.stdout);
  assert.equal(a.moved.product.ticket, "SHOP-12");
  assert.deepEqual(b, { id: "b", moved: null });

});

/** A plan with one new ready API block, its change log dated `day`. */
const planText = (day, extra = []) =>
  [
    "# Sales — Orders",
    "- Ticket: none",
    "- Cases: none",
    ...extra,
    "",
    "## Test cases",
    "### 1. Lists the orders",
    "- Level: API — the orders list · Tag: @regression · Role: customer · TMS: —",
    "- Route: api GET /api/orders → 200 · id",
    "- Value: Core · Severity: Major · Priority: P1",
    "- Why: main scenario",
    "- Status: ready to implement now",
    "- Data: none",
    "",
    "## Change log",
    `- ${day} — new plan — cases affected: none, new plan`,
    "",
  ].join("\n");

test("the gate: new ready blocks typed now need the product looked at since the plan's change — or a Product source: none line", (t) => {
  const { write, node, read } = setup(t);
  const RULE = /new block\(s\) planned, but (.*) — look first: npm run product:changes -- shop/;
  const gate = (env) => node("scripts/gate/check.mjs", [], { ...withoutCi(), AQA_BASE_BRANCH: "", ...env }).out;
  write(PLAN, planText("2026-11-20"));
  assert.match(gate(), new RegExp(`orders\\.md — 1 ${RULE.source.replace("(.*)", "state/product-changes/shop\\.md is missing")}`));
  assert.doesNotMatch(gate({ CI: "true" }), RULE, "silent on CI");

  write("state/product-changes/shop.md", "## 2026-11-19 — since 2026-11-01: none\n");
  assert.match(gate(), /the product was last looked at 2026-11-19, before this plan's change of 2026-11-20/);
  write("state/product-changes/shop.md", "## 2026-11-20 — since 2026-11-01: none\n");
  assert.doesNotMatch(gate(), RULE);


  write(PLAN, planText("2026-11-21", ["- Product source: none — the product repo is not shared with QA"]));
  assert.doesNotMatch(gate(), RULE, "the escape line");

  write(PLAN, planText("2026-11-21"));
  write("specs/project-map.md", read("specs/project-map.md").replace("product source: ../web-shop src\n", ""));
  assert.doesNotMatch(gate(), RULE, "no product source: silent");
});

test("case:texts reads the map's product source when no --repo is given", (t) => {
  const { write, node } = setup(t);
  write(
    PLAN,
    [
      "# Sales — Orders",
      "",
      "## Test cases",
      "### 1. TC-7 · Customer saves an order",
      "- Level: UI — the order on its page · Tag: @regression · Role: customer · TMS: TC-7",
      "- Status: ready to implement now",
      "- Steps:",
      '  1. Open "Your orders"',
      '     - expect: the button "Save order" and the toast "Order archived"',
      "",
    ].join("\n"),
  );
  const done = node("scripts/agent/case-texts.mjs", ["shop"]);
  assert.equal(done.status, 0, done.out);
  assert.match(done.out, /#1 TC-7 — missing: "Order archived"$/m, "Save order is on the default branch, not in the clone's working tree");
  assert.match(done.out, /3 quoted text\(s\) checked in \.\.[\\/]web-shop at origin\/HEAD \(src\); 1 not found/);
});
