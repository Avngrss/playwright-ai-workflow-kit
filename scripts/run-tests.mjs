/**
 * Runs the tests — every npm test script comes here, and the language pack runs them (scripts/pack/contracts.md
 * §Runs): this file says what to run, the pack how. Before a run, the last run's Allure results are cleared and
 * the browser the pack's runner needs is installed when missing; after it, the
 * red tests a second try can tell apart run again, one at a time (withStandSecondPass).
 *
 *   npm test                                          api, ui and e2e of every app (each app's smoke first)
 *   npm run test:api | test:ui | test:e2e             one layer of every app
 *   npm run test:smoke                                every app's smoke: the stand check, the account checks and each feature's @smoke test
 *   npm run test:regression | test:flaky              the @regression or the @flaky tests of every app. test:regression first looks
 *                                                     at each app's product (lookAtProduct): its merges since the last green run,
 *                                                     kept in reports/product-since.json; a full one, green, becomes the apps'
 *                                                     last green run (state/last-green.json); after it, the Blocked cases
 *                                                     with a sign their reason changed (blockedMayLift)
 *   npm run test:visual | test:cross-browser | test:responsive   the UI tests tagged for them (Firefox and WebKit installed when missing)
 *   npm run test:failed                               only the last run's failures and the tests it left unrun (after their app's smoke)
 *   npm run test:shuffle [-- <seed>]                  every layer of every app in a random order (files, and the tests in each), to
 *                                                     find tests that lean on each other's data; the seed is printed and kept in the
 *                                                     run summary (`shuffle`), the same seed gives the same order. Never the default
 *   npm run test:app -- my-app [smoke|api|ui|e2e]     one app: every layer, or one (several: my-app,other-app)
 *   npm run test:app -- my-app <spec> --with-browsers  and its @cross-browser / @responsive tests in Firefox, WebKit and a phone too
 *   npm run test:feature -- wishlist                  the feature folder's API and UI tests (tests/<api|ui>/<app>/<area>/<feature>/)
 *   npm run test:ui -- -g "menu"                      the runner's own options go last
 *   npm run verify -- my-app <specs…> [--with-browsers]  the verify skill's run: gate, can-fail, one run (scripts/agent/verify.mjs)
 *
 *   node scripts/run-tests.mjs --browsers [--check]   only the browser: install it when missing (postinstall), or say what is there
 *
 * `npm run test:ui -- --project=ui:my-app` does not narrow a run (the runner adds a second project to
 * the first): use test:app. The apps come from specs/project-map.md.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Every module past Node's own is loaded when a run starts: the installer's package (npx) holds this file alone, and
// its postinstall (`--browsers`) runs here before the test home exists.
const here = (file) => pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), file)).href;
const ROOT = process.cwd();

// What each npm script runs — a selection the language pack turns into its runner's own options
// (scripts/pack/contracts.md §Runs) — and whether it needs a browser.
const ACTIVE_ONLY = ["@wip", "@flaky"];
const EVERY_LAYER = ["api", "ui", "e2e"];
const RUNS = {
  all: { selection: { layers: EVERY_LAYER }, browser: true },
  api: { selection: { layers: ["api"] }, browser: false },
  ui: { selection: { layers: ["ui"] }, browser: true },
  e2e: { selection: { layers: ["e2e"] }, browser: true },
  smoke: { selection: { layers: ["smoke", "sign-in", ...EVERY_LAYER], tags: ["@smoke"], exclude: ACTIVE_ONLY }, browser: true },
  regression: { selection: { layers: EVERY_LAYER, tags: ["@regression"], exclude: ACTIVE_ONLY }, browser: true },
  flaky: { selection: { layers: EVERY_LAYER, tags: ["@flaky"] }, browser: true },
  visual: { selection: { layers: ["ui"], tags: ["@visual"], exclude: ACTIVE_ONLY }, browser: true },
  "cross-browser": { selection: { layers: ["ui"], browsers: ["firefox", "webkit"], tags: ["@cross-browser"], exclude: ACTIVE_ONLY }, browser: true, otherBrowsers: true },
  responsive: { selection: { browsers: ["mobile"], tags: ["@responsive"], exclude: ACTIVE_ONLY }, browser: true },
  failed: { selection: { lastFailed: true }, browser: true },
  shuffle: { selection: { layers: EVERY_LAYER, exclude: ACTIVE_ONLY }, browser: true },
};
const APP_LAYERS = ["smoke", "api", "ui", "e2e"];
// An app's every project: its layers and its account checks (sign-in:<app>, after its stand smoke; nothing waits for them).
const APP_PROJECTS = ["smoke", "sign-in", "api", "ui", "e2e"];

/** The apps of specs/project-map.md §Apps and services — the template's `default` row aside. */
export function appsOfMap() {
  const mapFile = path.join(ROOT, "specs", "project-map.md");
  const map = fs.existsSync(mapFile) ? fs.readFileSync(mapFile, "utf8").replace(/\r\n/g, "\n") : "";
  const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(map)?.[1] ?? "";
  const slugs = section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split("|")[1]?.trim())
    .filter((slug) => slug && slug !== "Platform" && slug !== "default" && !/^-+$/.test(slug));
  return [...new Set(slugs)];
}

function clearAllureResults() {
  const results = path.join(ROOT, "reports", "allure", "results");
  const count = fs.existsSync(results) ? fs.readdirSync(results).length : 0;
  fs.rmSync(results, { recursive: true, force: true });
  fs.mkdirSync(results, { recursive: true });
  if (count) console.log(`Cleared the last run's Allure results (${count} item(s))`);
}

// The second pass: every red test whose failure a second try can tell apart — the stand's (no answer, out of time)
// and the checks' (an element, a check, an answer, a request) — runs again at the end, alone (one worker, no retry,
// its own output folders, so the first pass's traces and report stay), in the project it failed in only. Passed now →
// not red: "the stand was slow" for the stand's causes, "unstable — passed alone" for the others, and it leaves the
// list of the last run's failures; failed again → red, "failed twice". Never the smoke (a dead stand stops the
// run on purpose), never a cause a second try only repeats. The causes are core's (scripts/report/causes.json
// `secondPass`), at most `secondPassMax` tests — the first ones; past that many a second pass tells little, and the
// pack's summary says so of the rest. AQA_RUNNER tells the first pass a second one follows, AQA_SECOND_PASS that this is it.
const STARTED = Date.now();
const fromRoot = (file) => path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join("/");
const vocabularyOf = (root) => JSON.parse(fs.readFileSync(path.join(root, "scripts", "report", "causes.json"), "utf8"));

/** The causes a second try can tell apart — scripts/report/causes.json `secondPass`, their labels. */
export function slowCauses(root = ROOT) {
  return new Set(vocabularyOf(root).causes.filter((cause) => cause.secondPass).map(({ label }) => label));
}

/** The red tests a second pass runs again: a `secondPass` cause, not the smoke — the first `secondPassMax`. */
export function secondPassOf(summary, root = ROOT) {
  const slow = slowCauses(root);
  const fromHome = (file) => path.relative(root, path.resolve(root, file)).split(path.sep).join("/");
  const red = (summary?.tests ?? []).filter(({ outcome, cause, file }) => outcome === "unexpected" && slow.has(cause) && !fromHome(file).startsWith("tests/smoke/"));
  return red.slice(0, vocabularyOf(root).secondPassMax ?? 20);
}

/** The run's exit status after the second pass; the first pass's when none was needed or anything else failed too. */
function withStandSecondPass(pack, status) {
  const summaryFile = path.join(ROOT, "reports", "run-summary.json");
  const read = () => {
    try {
      return fs.statSync(summaryFile).mtimeMs >= STARTED ? JSON.parse(fs.readFileSync(summaryFile, "utf8")) : undefined;
    } catch {
      return undefined;
    }
  };
  const first = read();
  const again = secondPassOf(first);
  if (status === 0 || !again.length) return status;

  const copy = path.join(ROOT, "test-results", "run-summary.first-pass.json");
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.writeFileSync(copy, JSON.stringify({ ...first, secondPass: again.map(({ id }) => id) }, null, 2));
  console.log(`\n${again.length} red test(s) — running them again, one at a time, to tell a repeatable failure from a passing one...`);
  process.env.AQA_SECOND_PASS = copy;
  const projects = [...new Set(again.flatMap(({ project }) => (project ? [project] : [])))];
  const locations = [...new Set(again.map(({ file, line }) => `${fromRoot(file)}:${line}`))];
  const secondStatus = pack.runTests({ projects, locations, workers: 1, retries: 0, secondPass: true });
  delete process.env.AQA_SECOND_PASS;
  fs.rmSync(copy, { force: true });

  const merged = read();
  // Tests the second pass passed leave the runner's list of the last run's failures (npm run test:failed).
  const passedAlone = [...(merged?.slow ?? []), ...(merged?.tests ?? []).filter(({ secondPass }) => secondPass === "passed on its second pass")];
  pack.dropFromLastFailed(passedAlone.map(({ id }) => id));
  return secondStatus === 0 && merged?.counts?.needLook === 0 ? 0 : status;
}

/** test:shuffle: every layer in a random order — the seed given first, else a new one (digits, so it is easy to repeat). */
export function shuffleRun([first, ...rest] = []) {
  const given = first !== undefined && !first.startsWith("-");
  const seed = given ? first : String(Math.floor(Math.random() * 1_000_000));
  return { ...RUNS.shuffle, selection: { ...RUNS.shuffle.selection, shuffle: seed }, extra: given ? rest : [first, ...rest].filter((each) => each !== undefined) };
}

/** The shuffled run's seed in its summary: `shuffle: { seed }` in run-summary.json, one line under run-summary.md. */
export function keepShuffleSeed(root, seed, since) {
  const file = path.join(root, "reports", "run-summary.json");
  try {
    if (fs.statSync(file).mtimeMs < since) return;
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), shuffle: { seed } }, null, 2));
  } catch {
    return;
  }
  const markdown = path.join(root, "reports", "run-summary.md");
  if (fs.existsSync(markdown)) fs.appendFileSync(markdown, `\n🔀 Shuffled order, seed ${seed} — the same order again: npm run test:shuffle -- ${seed}\n`);
}

/** One app's tests (several apps': `alpha,beta`): every layer (its smoke first, the layers' dependency), one layer, or its smoke. */
function appRun([app, second, ...rest]) {
  const apps = appsOfMap();
  const asked = (app ?? "").split(",").filter(Boolean);
  if (!asked.length || asked.some((one) => !apps.includes(one))) {
    console.error(`Which app? npm run test:app -- <app>[,<app>…] [${APP_LAYERS.join("|")}] — apps in specs/project-map.md: ${apps.join(", ") || "none yet"}`);
    process.exit(1);
  }
  const layer = APP_LAYERS.includes(second) ? second : undefined;
  const given = layer ? rest : [second, ...rest].filter((value) => value !== undefined);
  // Its own layers — and with --with-browsers its other browsers' projects (firefox:, webkit:, mobile:), each of which
  // runs only its tagged tests (@cross-browser, @responsive): one command, so one set of results.
  const otherBrowsers = given.includes("--with-browsers");
  const extra = given.filter((value) => value !== "--with-browsers");
  const scope = layer === "smoke" ? { layers: APP_PROJECTS, tags: ["@smoke"], exclude: ACTIVE_ONLY } : { layers: layer ? [layer] : APP_PROJECTS };
  const browsers = otherBrowsers ? ["firefox", "webkit", "mobile"] : [];
  return { selection: { ...scope, browsers, apps: asked }, extra, browser: layer !== "api" || otherBrowsers, otherBrowsers };
}

/**
 * The feature folder's API and UI tests (tests/<api|ui>/<app>/<area>/<feature>/) — an app or area folder of the same
 * name does not match. E2E journeys have no feature folder.
 */
export function featureRun([feature, ...rest]) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(feature ?? "")) {
    console.error("Which feature? npm run test:feature -- <feature folder, e.g. wishlist> [runner options]");
    process.exit(1);
  }
  return { selection: { layers: ["api", "ui"], feature }, extra: rest, browser: true };
}

// The product before a regression run: each app's merges since its last green run (state/last-green.json; none
// yet → the last 7 days), from its `product source:` lines (its web app, its API, its services) — one line per app,
// no AI. A source not readable (no repo, git refusing, out of time) is said in that line, never a failed run. The
// file AQA_PRODUCT_SINCE names (reports/product-since.json) is what the run's reporters hold each red test to
// (scripts/report/what-moved.mjs, scripts/pack/contracts.md §Product since).
const NO_GREEN_YET_DAYS = 7;

/**
 * What the stand runs: a red test the product explains is held to the build the stand serves, not to the product's
 * ref — a ticket merged after that build is not on the stand, and a test healed to it fails there until a deploy. Read
 * from the web app's address in .env and the app's first `product source:` (its web app's repo).
 */
export async function standOf(root, app, source, keyPattern) {
  const { mergedAfter, standAddressOf, standBuild } = await import(here("agent/product-since.mjs"));
  const address = standAddressOf(root, app);
  if (!address) return undefined;
  const build = await standBuild(address);
  if (!build.built) {
    console.log(`Stand ${app}: build not read — ${build.error}`);
    return build;
  }
  let after = [];
  try {
    after = mergedAfter(source, build.built, { keyPattern });
  } catch (error) {
    console.log(`Stand ${app}: built ${build.built}; ${source.name} not read — ${String(error.stderr ?? error.message).trim().split("\n")[0]}`);
    return build;
  }
  const keys = [...new Set(after.flatMap(({ keys }) => keys))];
  const shown = keys.length > 8 ? `${keys.slice(0, 8).join(", ")} +${keys.length - 8}` : keys.join(", ");
  console.log(`Stand ${app}: built ${build.built} (${build.from})${after.length ? ` — ${after.length} merge${after.length === 1 ? "" : "s"} of ${source.name} since, not on it: ${shown || "no ticket key"}` : ` — has every merge of ${source.name}`}`);
  return { ...build, repo: source.name, after };
}

/** Looks at every app's product before a regression run; writes reports/product-since.json when any source was read. */
export async function lookAtProduct(root = ROOT, apps = appsOfMap()) {
  const { dayOf, lastGreenDays, mergesOfSources, productSourcesOf, ticketKeyPattern } = await import(here("agent/product-since.mjs"));
  // reports/, not test-results/: the runner empties test-results/ as the run starts.
  const file = path.join(root, "reports", "product-since.json");
  fs.rmSync(file, { force: true });
  const green = lastGreenDays(root);
  const keyPattern = ticketKeyPattern(root);
  const looked = {};
  for (const app of apps) {
    const sources = productSourcesOf(root, app);
    if (!sources.length) {
      console.log(`Product ${app}: not looked at — no \`product source:\` line in its app-wide block`);
      continue;
    }
    // The moment the last green run started (git reads from it); its day for the people reading.
    const sinceAt = green[app] ?? dayOf(new Date(Date.now() - NO_GREEN_YET_DAYS * 86_400_000));
    const since = sinceAt.slice(0, 10);
    const merges = mergesOfSources(sources, sinceAt, { timeout: 60_000, keyPattern });
    const read = merges.sources.filter(({ error }) => !error);
    const failed = merges.sources.filter(({ error }) => error).map(({ name, error }) => `${name} not read — ${error}`);
    const keys = merges.keyed.map(({ key }) => key);
    const commits = merges.keyed.reduce((sum, { count }) => sum + count, 0) + merges.unkeyed.length;
    const shown = keys.length > 8 ? `${keys.slice(0, 8).join(", ")} +${keys.length - 8}` : keys.join(", ");
    const from = green[app] ? "the last green run" : `${NO_GREEN_YET_DAYS} days back, no green run kept yet`;
    const what = commits ? `${shown || "no ticket key"} (${commits} commit${commits === 1 ? "" : "s"})` : "no changes";
    const at = read.map(({ name, ref, sha, fetched }) => `${name} ${ref} ${sha}${fetched ? "" : " (not fetched)"}`).join(", ");
    console.log(`Product ${app} since ${since} (${from}): ${read.length ? `${what} — ${at}` : "not looked at"}${failed.length ? `; ${failed.join("; ")}` : ""}`);
    if (!read.length) continue;
    const stand = await standOf(root, app, read[0], keyPattern);
    looked[app] = { since, sinceAt, sinceGreen: Boolean(green[app]), sources: read.map(({ name, repo, folder, ref, sha }) => ({ name, repo, folder: folder ?? null, ref, sha })), keyed: merges.keyed, unkeyed: merges.unkeyed, ...(stand ? { stand } : {}) };
  }
  if (!Object.keys(looked).length) return undefined;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ version: 1, apps: looked }, null, 2)}\n`);
  return file;
}

/** After a regression run: a full one (no selection of its own), green, makes the moment it started the apps' last green run. */
export async function afterRegression(root, { rest, status, apps, startedAt = new Date() }) {
  if (rest.length || status !== 0) return false;
  const { markGreen, momentOf } = await import(here("agent/product-since.mjs"));
  markGreen(root, apps, momentOf(startedAt));
  return true;
}

// After a run: the plans' cases Blocked on a known bug whose test passed in it ("Known bug looks fixed") — their *Not
// now* line names the bug's case id or ticket (agent/blocked-on.mjs); after a regression run, also every Blocked line
// with a sign its reason changed (`npm run blocked`), so a case nobody re-checked does not stay Blocked for good. Both
// go under the run summary and to the console; planning the cases again is the user's call — nothing is changed here.
const LOOKS_FIXED = "Known bug looks fixed — retest the ticket";

function underSummary(root, heading, lines) {
  console.log(["", `${heading}:`, ...lines.map((line) => `  ${line}`)].join("\n"));
  const summary = path.join(root, "reports", "run-summary.md");
  if (fs.existsSync(summary)) fs.appendFileSync(summary, ["", `## ${heading}`, "", ...lines.map((line) => `- ${line}`), ""].join("\n"));
}

/** The Blocked cases waiting on a known bug that looks fixed in this run (reports/run-summary.json of this run only). */
export async function blockedOnFixedBugs(root = ROOT, since = STARTED) {
  const file = path.join(root, "reports", "run-summary.json");
  let data;
  try {
    data = fs.statSync(file).mtimeMs >= since ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
  } catch {
    return [];
  }
  const fixed = (data?.tests ?? []).filter(({ verdict }) => verdict === LOOKS_FIXED);
  if (!fixed.length) return [];
  const { blockedOn, caseIdOf, shownBlocked } = await import(here("agent/blocked-on.mjs"));
  const lines = fixed.flatMap(({ title, ticket }) => shownBlocked(blockedOn(root, { test: title, ticket })).map((each) => `${each} — waited on ${caseIdOf(title) ?? title}${ticket ? ` (${ticket})` : ""}`));
  if (lines.length) underSummary(root, "Waiting on a known bug that looks fixed — plan them again on the user's word", lines);
  return lines;
}

/**
 * After a regression run: the Blocked lines with a sign their reason changed, and those Blocked on a bug no test
 * watches (no run retests that bug) — a line each, so a case nobody re-checked does not stay Blocked for good.
 */
export async function blockedMayLift(root = ROOT, pack = undefined) {
  let all;
  try {
    const { blockedLines, testedIdsOf } = await import(here("agent/blocked.mjs"));
    all = blockedLines(root, { tested: testedIdsOf(pack?.listTests()) });
  } catch {
    return [];
  }
  const { caseIdOf } = await import(here("agent/blocked-on.mjs"));
  const ids = (lines) => lines.map(({ title }) => caseIdOf(title) ?? title).join(", ");
  const signed = all.filter(({ signs }) => signs.length);
  const unwatched = all.filter(({ signs, unwatched: lost }) => !signs.length && lost);
  const lines = [
    signed.length && `${signed.length} (${ids(signed)}) — npm run blocked, then /blocked`,
    unwatched.length && `Blocked on a bug no test watches: ${unwatched.length} (${ids(unwatched)}) — no run retests it: the agent finds each ticket and reads its state (npm run blocked)`,
  ].filter(Boolean);
  if (!lines.length) return [];
  underSummary(root, "Blocked cases that may lift", lines);
  return lines;
}

async function main([what, ...rest]) {
  if (what === "--browsers") {
    // The kit fetched as the installer's package (npx) holds no pack: the browser comes with the test home's own npm install.
    const pack = await import(here("pack/index.mjs")).then(({ loadPack }) => loadPack(ROOT)).catch(() => undefined);
    if (!rest.includes("--check")) return pack?.ensureBrowsers({ postinstall: true });
    const { ready, line } = pack?.ensureBrowsers({ check: true }) ?? { ready: false, line: "missing: the language pack (scripts/pack/) — run it in the test home" };
    console.log(line);
    process.exit(ready ? 0 : 1);
  }
  const run = what === "app" ? appRun(rest) : what === "feature" ? featureRun(rest) : what === "shuffle" ? shuffleRun(rest) : RUNS[what] && { ...RUNS[what], extra: rest };
  if (!run) {
    console.error(`node scripts/run-tests.mjs <${[...Object.keys(RUNS), "app", "feature"].join("|")}> [runner options] | --browsers [--check]`);
    process.exit(1);
  }
  const { loadPack } = await import(here("pack/index.mjs"));
  const { keepLastResults } = await import(here("report/last-results.mjs"));
  const pack = await loadPack(ROOT);
  // Without a failed test, a rerun of the last failures would run every test.
  if (what === "failed" && !pack.lastFailed()) {
    console.log("The last run left no failures — nothing to rerun");
    process.exit(0);
  }
  clearAllureResults();
  if (run.browser) pack.ensureBrowsers({ others: Boolean(run.otherBrowsers) && !run.extra.includes("--list") });
  process.env.AQA_RUNNER = "scripts/run-tests.mjs";
  delete process.env.AQA_PRODUCT_SINCE;
  if (what === "regression") {
    const looked = await lookAtProduct();
    if (looked) process.env.AQA_PRODUCT_SINCE = looked;
  }
  if (run.selection.shuffle) console.log(`Shuffled order, seed ${run.selection.shuffle} — the same order again: npm run test:shuffle -- ${run.selection.shuffle}\n`);
  const status = withStandSecondPass(pack, pack.runTests({ selection: run.selection, extra: run.extra }));
  if (run.selection.shuffle) keepShuffleSeed(ROOT, run.selection.shuffle, STARTED);
  // Each request answer's median joins this machine's history; one slower than its usual is named under the summary.
  const { keepAnswerTimes } = await import(here("report/answer-times.mjs"));
  keepAnswerTimes(ROOT, { since: STARTED });
  await blockedOnFixedBugs();
  if (what === "regression") {
    await blockedMayLift(ROOT, pack);
    await afterRegression(ROOT, { rest, status, apps: appsOfMap(), startedAt: new Date(STARTED) });
  }
  // Each test's last result joins reports/last-results.json, from the run summary (a spoiled run adds none).
  keepLastResults(ROOT, { since: STARTED });
  process.exit(status);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
