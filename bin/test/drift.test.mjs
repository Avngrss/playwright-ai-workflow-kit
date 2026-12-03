/**
 * R7 drift guard — `npm run kit:test`: the failure's readable text and its cause live in two languages (the TypeScript
 * pack's src/reporting/readable-error.ts and failure-cause.ts, the Python pack's readable_error.py and failure_cause.py).
 * The shared cases of bin/test/fixtures/drift/ run against both: readable.json — a raw error each runner words its own
 * way → the one readable text; causes.json — a failure's facts → its cause and verdict, every cause of
 * scripts/report/causes.json reached. Then both packs' check-by-hand and note words are compared case by case.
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
const readable = JSON.parse(withToken(fs.readFileSync(path.join(FIXTURES, "readable.json"), "utf8"))).cases;
const causes = JSON.parse(fs.readFileSync(path.join(FIXTURES, "causes.json"), "utf8")).cases;
const vocabulary = JSON.parse(fs.readFileSync(path.join(KIT, "scripts", "report", "causes.json"), "utf8"));
const verdictOf = (label) => vocabulary.causes.find((cause) => cause.label === label)?.verdict;
// The words each pack's check by hand names its own helper with.
const ownWords = (text) => text?.replace(/\bexpectStandData\b/g, "expect_stand_data");

/** The TypeScript pack's reading, loaded as Node strips its types: copies whose causes.json import Node resolves. */
async function tsReading() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-drift-ts-"));
  const source = (name) => fs.readFileSync(path.join(KIT, "src", "reporting", name), "utf8");
  const causesUrl = pathToFileURL(path.join(KIT, "scripts", "report", "causes.json")).href;
  fs.writeFileSync(path.join(dir, "failure-cause.mts"), source("failure-cause.ts").replace(/from "\.\.\/\.\.\/scripts\/report\/causes\.json";/, `from ${JSON.stringify(causesUrl)} with { type: "json" };`));
  fs.writeFileSync(path.join(dir, "readable-error.mts"), source("readable-error.ts"));
  const [cause, error] = await Promise.all([import(pathToFileURL(path.join(dir, "failure-cause.mts")).href), import(pathToFileURL(path.join(dir, "readable-error.mts")).href)]);
  return { dir, explainFailure: cause.explainFailure, readableMessage: error.readableMessage };
}

const spelled = (text, locators, language) => Object.entries(locators ?? {}).reduce((out, [placeholder, each]) => out.replaceAll(placeholder, each[language]), text);
const ts = await tsReading();
process.on("exit", () => fs.rmSync(ts.dir, { recursive: true, force: true }));

function tsCause(each) {
  const facts = { sessionEnded: false, passed: false, ...each.facts };
  if (each.ts) facts.message = ts.readableMessage(each.ts);
  return ts.explainFailure(facts);
}

test("the shared cases reach every cause of core's list (scripts/report/causes.json)", () => {
  const reached = new Set(causes.map(({ cause }) => cause));
  for (const { label } of vocabulary.causes) assert.ok(reached.has(label), `no drift case reaches "${label}"`);
  for (const each of causes) assert.ok(verdictOf(each.cause), `${each.name}: "${each.cause}" is not core's`);
});

test("the TypeScript reading gives every shared case its readable text, cause and verdict", () => {
  for (const each of readable) assert.equal(ts.readableMessage(each.ts), spelled(each.readable, each.locators, "ts"), each.name);
  for (const each of causes) {
    const explained = tsCause(each);
    assert.equal(explained.cause, each.cause, each.name);
    assert.equal(explained.verdict, each.verdict ?? verdictOf(each.cause), each.name);
  }
});

test("the Python reading gives the same — and words its check by hand and note as the TypeScript one", { timeout: 600_000 }, (t) => {
  const { pythonCommand } = { pythonCommand: null };
  void pythonCommand;
  return (async () => {
    const reader = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
    const python = reader.pythonCommand(PACK);
    if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
    const venv = pytestVenv(python);
    if (!venv.python) return t.skip(venv.why);
    const dir = pythonHome("kit-drift-python-");
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, "tests", "unit"), { recursive: true });
    fs.copyFileSync(path.join(KIT, "bin", "test", "python", "drift_units_test.py"), path.join(dir, "tests", "unit", "drift_units_test.py"));
    const out = path.join(dir, "drift-out.json");
    const env = { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", AQA_DRIFT_FIXTURES: FIXTURES, AQA_DRIFT_OUT: out, AQA_RUN_ID: "", AQA_SECOND_PASS: "", CI: "" };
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
  })();
});
