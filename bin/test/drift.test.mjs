/**
 * R7 drift guard — `npm run kit:test`: the failure's readable text, its cause and verdict, its needles and the run's
 * summary live in two languages (the TypeScript pack's src/reporting/readable-error.ts, failure-cause.ts,
 * what-changed.ts and run-summary.ts; the Python pack's readable_error.py, failure_cause.py, what_changed.py and
 * run_summary.py). The shared cases of bin/test/fixtures/drift/ run against both: readable.json — a raw error each
 * runner words its own way → the one readable text; causes.json — a failure's facts (with what moved under it) → its
 * cause and verdict, every cause and every verdict of scripts/report/causes.json reached; needles.json (and every
 * readable case) → the needles core searches; summary.json — a run's tests → the same summary Markdown and data;
 * known-bugs.json — specs/known-bugs.md → the rows that mark tests (src/setup/known-bugs.ts, known_bugs.py) and their wait.
 * The TypeScript reading runs through Node's type stripping; the Python one through pytest (bin/test/python/drift_units_test.py).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT, PACK, pythonHome, pytestVenv } from "./python-home.mjs";

const FIXTURES = path.join(KIT, "bin", "test", "fixtures", "drift");
// A made-up session token ({"alg":"HS256"}.{"sub":"manager"}.signature-here), built at run time: the case files hold
// only {{made-up-jwt}}, so no token-shaped string sits in the repository for secret scanners.
const b64 = (text) => Buffer.from(text).toString("base64url");
export const MADE_UP_JWT = [b64(JSON.stringify({ alg: "HS256" })), b64(JSON.stringify({ sub: "manager" })), b64("signature-here")].join(".");
const withToken = (text) => text.replaceAll("{{made-up-jwt}}", MADE_UP_JWT);
const readJson = (name) => JSON.parse(withToken(fs.readFileSync(path.join(FIXTURES, name), "utf8")));
const readable = readJson("readable.json").cases;
const causes = readJson("causes.json").cases;
const needles = readJson("needles.json").cases;
const summary = readJson("summary.json");
const knownBugCases = readJson("known-bugs.json").cases;
const vocabulary = JSON.parse(fs.readFileSync(path.join(KIT, "scripts", "report", "causes.json"), "utf8"));
const verdictOf = (label) => vocabulary.causes.find((cause) => cause.label === label)?.verdict;
// The words each pack's check by hand names its own helper with.
const ownWords = (text) => text?.replace(/\bexpectStandData\b/g, "expect_stand_data");

/** The TypeScript pack's reading, loaded as Node strips its types: copies whose imports Node resolves. */
async function tsReading() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-drift-ts-"));
  const source = (name) => fs.readFileSync(path.join(KIT, "src", "reporting", name), "utf8");
  const causesUrl = pathToFileURL(path.join(KIT, "scripts", "report", "causes.json")).href;
  const own = (text) => text.replace(/from "\.\.\/\.\.\/scripts\/report\/causes\.json";/, `from ${JSON.stringify(causesUrl)} with { type: "json" };`).replace(/from "\.\/(failure-cause|what-changed)";/g, 'from "./$1.mts";').replace(/from "\.\.\/setup\/request-capture";/, 'from "./request-capture.mts";');
  for (const name of ["failure-cause", "readable-error", "what-changed", "run-summary"]) fs.writeFileSync(path.join(dir, `${name}.mts`), own(source(`${name}.ts`)));
  // The answer limits the summary's slow-answers line names (its other code is the page's, never run here).
  fs.writeFileSync(path.join(dir, "request-capture.mts"), fs.readFileSync(path.join(KIT, "src", "setup", "request-capture.ts"), "utf8"));
  const load = (name) => import(pathToFileURL(path.join(dir, `${name}.mts`)).href);
  // The known-bugs reader resolves its file from __dirname, which an ES module lacks: any folder does, the text is given.
  fs.writeFileSync(path.join(dir, "known-bugs.mts"), fs.readFileSync(path.join(KIT, "src", "setup", "known-bugs.ts"), "utf8").replace(/\b__dirname\b/g, JSON.stringify(dir)));
  const [cause, error, changed, run, bugs, capture] = await Promise.all(["failure-cause", "readable-error", "what-changed", "run-summary", "known-bugs", "request-capture"].map(load));
  return { dir, foldedPath: capture.foldedPath, explainFailure: cause.explainFailure, readableMessage: error.readableMessage, needlesOf: changed.needlesOf, runSummary: run.runSummary, afterSecondPass: run.afterSecondPass, knownBugsIn: bugs.knownBugsIn, waitingFor: bugs.waitingFor };
}

const spelled = (text, locators, language) => Object.entries(locators ?? {}).reduce((out, [placeholder, each]) => out.replaceAll(placeholder, each[language]), text);
const ts = await tsReading();
const { secondPassOf } = await import(pathToFileURL(path.join(KIT, "scripts", "run-tests.mjs")).href);
process.on("exit", () => fs.rmSync(ts.dir, { recursive: true, force: true }));

function tsCause(each) {
  const facts = { sessionEnded: false, passed: false, ...each.facts };
  if (each.ts) facts.message = ts.readableMessage(each.ts);
  return ts.explainFailure(facts);
}

const tsNeedles = (raw) => ts.needlesOf(ts.readableMessage(raw), raw);

// ── The run summary: a case's tests as the TypeScript reporter's entries ──────────────────────────────
const CHECK = { file: "tests/ui/shop/orders/cart/cart.ui.spec.ts", project: "ui:shop", app: "shop", outcome: "unexpected", verdict: "Not explained by the run — the agent decides", cause: "check did not match", step: "Check" };
/** The case's tests, `checks` failing checks added (the Python side adds the same). */
const testsOf = (each) => [...each.entries, ...Array.from({ length: each.checks ?? 0 }, (_, i) => ({ ...CHECK, id: `check-${i}`, title: `Check ${i + 1}`, line: 200 + i }))];
const tsEntry = (home) => (each) => ({
  test: {
    id: each.id,
    title: each.title,
    location: { file: path.join(home, each.file), line: each.line },
    parent: { project: () => (each.project ? { name: each.project } : undefined) },
    // The page fixture's note of the server's answers over 5 s (pages.fixture.ts; the Python entry's slowAnswers).
    // A skip's reason (the auth fixture's, for an account with no credentials here; the Python entry's skip).
    // Every answer's time by request (the page fixture's "answer-times"; the Python entry's answerTimes).
    annotations: [...(each.slowAnswers ? [{ type: "slow-answers", description: each.slowAnswers.join("\n") }] : []), ...(each.answerTimes ? [{ type: "answer-times", description: JSON.stringify(each.answerTimes) }] : []), ...(each.skip ? [{ type: "skip", description: each.skip }] : [])],
    results: [],
  },
  outcome: each.outcome,
  explained: each.verdict ? { verdict: each.verdict, cause: each.cause, checkByHand: each.checkByHand ?? "", note: each.note } : undefined,
  checkByHand: each.checkByHand,
  step: each.step,
  ticket: each.ticket,
  plan: each.plan,
  locator: each.locator,
  app: each.app,
  dialog: each.dialog,
  changed: each.changed,
  leftover: !!each.leftover,
});

function summaryHome() {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "kit-drift-summary-")));
  for (const each of summary.cases) {
    for (const [plan, text] of Object.entries(each.plans ?? {})) {
      fs.mkdirSync(path.dirname(path.join(home, plan)), { recursive: true });
      fs.writeFileSync(path.join(home, plan), text);
    }
  }
  return home;
}

/** The TypeScript summary of a case: its first pass, then — with `again` / `againFails` — its second. */
function tsSummary(each, home) {
  const entry = tsEntry(home);
  const tests = testsOf(each);
  const options = { home, runner: !!each.runner, product: each.product, now: new Date(summary.finishedAt) };
  const first = ts.runSummary(tests.map(entry), new Date(summary.startedAt), options);
  if (!each.again && !each.againFails) return first;
  const rerun = secondPassOf(first.data, KIT).map(({ id }) => id);
  const again = each.againFails ? tests.filter(({ id }) => rerun.includes(id)) : each.again;
  return ts.afterSecondPass({ ...first.data, secondPass: rerun }, again.map(entry), home, each.product, new Date(summary.finishedAt));
}

const comparable = (data) => JSON.parse(JSON.stringify(data, ["startedAt", "finishedAt", "counts", "tests", "slow", "stalePlans", "leftovers", "sameLocator", "next", "nextPath", "slowAnswers", "answerTimes", "answers", "median", "accounts", "where", "times", "longest", ...summaryKeys]));
const summaryKeys = ["total", "passed", "needLook", "knownBugs", "looksFixed", "unstable", "skipped", "slow", "id", "title", "file", "line", "project", "plan", "app", "dialog", "outcome", "verdict", "cause", "step", "ticket", "checkByHand", "note", "locator", "secondPass", "productChange", "tickets", "how", "mergedNearby", "productQuiet", "changed", "since", "sources", "test", "product", "commit", "local", "files", "subject", "date", "repo", "needle", "searched", "tests"];

test("the shared cases reach every cause and every verdict of core's list (scripts/report/causes.json)", () => {
  const reached = new Set(causes.map(({ cause }) => cause));
  for (const { label } of vocabulary.causes) assert.ok(reached.has(label), `no drift case reaches "${label}"`);
  for (const each of causes) assert.ok(verdictOf(each.cause), `${each.name}: "${each.cause}" is not core's`);
  const verdicts = new Set(causes.map((each) => each.verdict ?? verdictOf(each.cause)));
  for (const verdict of vocabulary.verdicts) assert.ok(verdicts.has(verdict), `no drift case reaches the verdict "${verdict}"`);
});

test("the TypeScript reading gives every shared case its readable text, cause, verdict and needles", () => {
  for (const each of readable) assert.equal(ts.readableMessage(each.ts), spelled(each.readable, each.locators, "ts"), each.name);
  for (const each of causes) {
    const explained = tsCause(each);
    assert.equal(explained.cause, each.cause, each.name);
    assert.equal(explained.verdict, each.verdict ?? verdictOf(each.cause), each.name);
  }
  for (const each of needles) assert.deepEqual(tsNeedles(each.ts), each.needles, each.name);
});

/** The TypeScript reading of a known-bugs case: each active row with how it reads in a report. */
const tsKnownBugs = (each) => ts.knownBugsIn(each.text.join("\n")).map((bug) => ({ ...bug, url: bug.url ?? null, waiting: ts.waitingFor(bug, Date.parse(each.now)) }));

test("the TypeScript pack reads specs/known-bugs.md as each case says", () => {
  for (const each of knownBugCases) assert.deepEqual(tsKnownBugs(each), each.rows, each.name);
});

test("the TypeScript run summary holds each case's words", () => {
  for (const { path: place, folded } of summary.folded) assert.equal(ts.foldedPath(place), folded, `${place}: its ids folded`);
  const home = summaryHome();
  try {
    for (const each of summary.cases) {
      const { markdown, data } = tsSummary(each, home);
      const said = `${markdown}\n${JSON.stringify(data)}`;
      for (const words of each.expect) assert.ok(said.includes(words), `${each.name}: no "${words}" in\n${markdown}`);
      for (const words of each.absent) assert.ok(!said.includes(words), `${each.name}: "${words}" in\n${markdown}`);
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("the Python reading gives the same — its check by hand, note, needles and run summary as the TypeScript one", { timeout: 600_000 }, (t) => {
  return (async () => {
    const reader = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
    const python = reader.pythonCommand(PACK);
    if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
    const venv = pytestVenv(python);
    if (!venv.python) return t.skip(venv.why);
    const dir = pythonHome("kit-drift-python-");
    const home = summaryHome();
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    });
    fs.mkdirSync(path.join(dir, "tests", "unit"), { recursive: true });
    fs.copyFileSync(path.join(KIT, "bin", "test", "python", "drift_units_test.py"), path.join(dir, "tests", "unit", "drift_units_test.py"));
    const out = path.join(dir, "drift-out.json");
    const env = { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", AQA_DRIFT_FIXTURES: FIXTURES, AQA_DRIFT_OUT: out, AQA_DRIFT_HOME: home, AQA_RUN_ID: "", AQA_SECOND_PASS: "", AQA_PRODUCT_SINCE: "", CI: "" };
    const done = spawnSync(venv.python, ["-m", "pytest", "tests/unit/drift_units_test.py", "-q", "-p", "no:randomly"], { cwd: dir, encoding: "utf8", env });
    assert.equal(done.status, 0, `${done.stdout}\n${done.stderr}`);
    const written = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.equal(Object.keys(written.readable).length, readable.length, "every readable case ran in Python");
    for (const each of causes) {
      const tsSays = tsCause(each);
      const pySays = written.causes[each.name];
      assert.ok(pySays, `${each.name}: not run in Python`);
      const unspelled = (text, language) => Object.entries(each.locators ?? {}).reduce((out, [placeholder, spelling]) => out?.replaceAll(spelling[language], placeholder), text);
      assert.equal(unspelled(pySays.checkByHand, "python"), unspelled(ownWords(tsSays.checkByHand), "ts"), `${each.name}: check by hand`);
      assert.equal(pySays.note ?? undefined, tsSays.note, `${each.name}: note`);
    }
    for (const each of [...needles, ...readable]) assert.deepEqual(written.needles[each.name], tsNeedles(each.ts), `${each.name}: needles`);
    for (const each of knownBugCases) assert.deepEqual(written.knownBugs?.[each.name], tsKnownBugs(each), `${each.name}: known bugs`);
    for (const { path: place, folded } of summary.folded) assert.equal(written.folded?.[place], folded, `${place}: its ids folded in Python`);
    for (const each of summary.cases) {
      const { markdown, data } = tsSummary(each, home);
      const pySays = written.summaries[each.name];
      assert.ok(pySays, `${each.name}: no Python summary`);
      assert.equal(pySays.markdown, markdown, `${each.name}: Markdown`);
      assert.deepEqual(comparable(pySays.data), comparable(data), `${each.name}: data`);
    }
  })();
});
