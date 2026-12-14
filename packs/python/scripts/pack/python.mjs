/**
 * The Python + pytest language pack (scripts/pack/contracts.md): what core asks of a test language, answered for
 * `*_test.py` specs written in the kit's style (`@describe` classes, `@test("…", tag=, annotation=tms(n), lock=)`,
 * `with step("…"):`). The test list is read from the source alone — Python's own ast (python/read_source.py, one
 * call for every file), no runner, no import — so it works on a spec that does not parse and on any git revision
 * (`sources`). Runs go through pytest with the kit's plugin (python/run.mjs, src/reporting/plugin.py); the gate's own
 * rules (python/gate/) judge the facts the same reader gives; the hooks (python/hooks.mjs) write spec:draft, app:add and
 * api:types as Python.
 *
 * In the kit this file is packs/python/scripts/pack/python.mjs; in a Python test home, scripts/pack/python.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import { core } from "./python/core.mjs";
import { collectFiles, PER_APP_KINDS } from "./python/files.mjs";
import { gateRules, sourceTexts } from "./python/gate/index.mjs";
import { rulesSaid } from "./python/gate/said.mjs";
import { addApp, apiTypes, draftSpec } from "./python/hooks.mjs";
import { lookAt } from "./python/look.mjs";
import { expectationOf, spoilOf, statesExpected } from "./python/spoil.mjs";
import { collectRulesOf, collectsFile, pythonCommand, readFacts } from "./python/reader.mjs";
import { argsOf, dataSweep, dropFromLastFailed, ensureBrowsers, installBrowsers, installPythonLine, lastFailed, printRunnerList, runTests, standFind, typecheck } from "./python/run.mjs";

const { listFiles } = await core("gate/context.mjs");
const { CASE_PREFIX, planOf, scenarioOf } = await core("gate/plans.mjs");

export const language = "python";

const ROOT = process.cwd();
const posix = (file) => file.replace(/\\/g, "/");
const fromRoot = (file) => posix(path.relative(ROOT, path.resolve(ROOT, file)));
const SPEC = /_test\.py$/;
const LAYERS = new Set(["api", "ui", "e2e", "smoke"]);

/**
 * Where specs and support code live (scripts/pack/contracts.md §The gate): a layer's file suffix, the template's smoke
 * files (the stand's, then the accounts'),
 * a file name's feature or journey in the folders' kebab spelling (`order_history_ui_test.py` → `order-history`), the
 * support kinds split by app. Folders under tests/ keep the kebab app, area and feature; Python names are snake.
 */
const specSuffix = (layer) => `_${layer}_test.py`;
const nameOf = (stem) => stem.replace(/_/g, "-");
export const sourceDirs = ["tests", "src"];
export const layout = {
  specSuffix,
  smokeFiles: ["stand_smoke_test.py", "sign_in_smoke_test.py"],
  signInFile: "sign_in_smoke_test.py",
  supportKinds: PER_APP_KINDS,
  isSpec: (file) => SPEC.test(file),
  nameOf,
  stemOf: (fileName, layer) => nameOf(fileName.endsWith(specSuffix(layer)) ? fileName.slice(0, -specSuffix(layer).length) : fileName),
};

/** Where a spec sits: tests/<layer>/<app>/<area>/<feature>/<file> · tests/e2e/<app>/<area>/<journey>_e2e_test.py · tests/smoke/<file>. */
function placeOf(file) {
  const parts = file.split("/");
  const layer = parts[0] === "tests" && LAYERS.has(parts[1]) ? parts[1] : null;
  const feature = layer === "api" || layer === "ui" ? parts.length === 6 : false;
  const journey = layer === "e2e" && parts.length === 5 ? layout.stemOf(parts[4], "e2e") : null;
  return {
    layer,
    app: layer && layer !== "smoke" && parts.length > 3 ? parts[2] : null,
    area: feature || journey ? parts[3] : null,
    feature: feature ? parts[4] : null,
    journey,
    plan: feature || journey ? planOf(file, layout) : null,
  };
}

/** The files under src/ a spec imports itself (`src.x` or a relative import), from the test home with forward slashes. */
function importsIn(imports, file) {
  const found = [];
  const existing = (base) => [`${base}.py`, `${base}/__init__.py`].find((candidate) => fs.existsSync(path.join(ROOT, candidate)) && fs.statSync(path.join(ROOT, candidate)).isFile());
  for (const { module, level, names } of imports) {
    let base;
    if (level === 0) base = module.replace(/\./g, "/");
    else {
      const up = path.posix.join(path.posix.dirname(file), ...Array(level - 1).fill(".."));
      base = path.posix.normalize(path.posix.join(up, ...(module ? module.split(".") : [])));
    }
    if (base !== "src" && !base.startsWith("src/")) continue;
    // `from src.pages.shop import cart_page` names a module of a package: the module's file when there is one.
    const named = names.map((name) => existing(`${base}/${name}`)).filter(Boolean);
    const own = existing(base);
    if (named.length) found.push(...named);
    else if (own) found.push(own);
  }
  return [...new Set(found)];
}

/** A value's text when the source spells one: a string or a number. */
const spelled = (value) => (value && !value.dynamic && (typeof value.value === "string" || typeof value.value === "number") ? String(value.value) : undefined);
/** A value as a list of values: a list's items, or the value itself. */
const itemsOf = (value) => (!value ? [] : (value.items ?? [value]));
/** The tags a `tag=` gives: its spelled `@…` texts, lower-case, as the TS reader reads `tag:`. */
const tagsIn = (value) =>
  itemsOf(value)
    .map(spelled)
    .filter((tag) => tag && /^@[a-z0-9-]+$/i.test(tag))
    .map((tag) => tag.toLowerCase());
const locksIn = (value) => itemsOf(value).map(spelled).filter(Boolean);
const decoratorOf = (decorators, name) => decorators.find((each) => each.name === name);

/**
 * The folder a spec's case links take — module-level `tms = case_links("<folder>")`, the `{folder}` of the map's
 * case link — when the source spells it (a text or a number); null when it gives none or builds it in code. And the
 * names a spec's case links are called by: `tms` and every name bound to case_links(…).
 */
function caseLinksOf(assignments) {
  const bound = assignments.filter(({ value }) => /(?:^|\.)case_links$/.test(value.call ?? ""));
  const folder = bound.length ? spelled(bound[0].value.args?.[0]) : undefined;
  return { folder: folder ?? null, helpers: new Set(["tms", ...bound.map(({ name }) => name)]) };
}

/**
 * The cases a test links in `annotation=`: tms(101) · tms("TC-101") · case_url("<url>") — one or a list. A link built
 * in code (tms(case_id), an f-string URL, a variable) has no value in the source: { key: null, url: null, dynamic: true };
 * a spelled URL whose case number does not read keeps its url with key null. One entry per key, every keyless kept.
 */
function casesOf(annotation, helpers) {
  const keyOf = new RegExp(`^(?:${CASE_PREFIX})?(\\d+)`);
  const found = [];
  for (const link of itemsOf(annotation)) {
    const argument = link.args?.[0];
    const text = spelled(argument);
    if (link.call && helpers.has(link.call)) {
      const key = text !== undefined ? keyOf.exec(text)?.[1] : undefined;
      found.push(key ? { key, written: text, url: null, dynamic: false } : { key: null, written: argument?.written ?? "", url: null, dynamic: true });
    } else if (link.call?.split(".").at(-1) === "case_url") {
      if (text !== undefined) found.push({ key: /(\d+)\D*$/.exec(text)?.[1] ?? null, written: text, url: text, dynamic: false });
      else found.push({ key: null, written: argument?.written ?? "", url: null, dynamic: true });
    } else if (!link.call && link.value === undefined) found.push({ key: null, written: link.written, url: null, dynamic: true });
  }
  const seen = new Set();
  return found.filter((link) => link.key === null || (!seen.has(link.key) && seen.add(link.key)));
}

/** Why a quarantined test is off: the nearest `# flaky: …` / `# wip: …` above it, else one anywhere in the spec. */
function quarantineReasonOf(comments, line, tags) {
  for (const tag of ["flaky", "wip"].filter((name) => tags.includes(`@${name}`))) {
    const reason = new RegExp(`^${tag}\\s*:\\s*(\\S.*)$`);
    const read = comments.map((comment) => ({ line: comment.line, reason: reason.exec(comment.text)?.[1] })).filter((comment) => comment.reason);
    const found = read.filter((comment) => comment.line < line).at(-1) ?? read[0];
    if (found) return found.reason.trim();
  }
  return null;
}

/** The tags a module gives every test: `pytestmark = describe_tags("@regression", …)` (or a list holding it). */
function moduleTagsOf(assignments) {
  const mark = assignments.find(({ name }) => name === "pytestmark")?.value;
  return itemsOf(mark)
    .filter((each) => /(?:^|\.)describe_tags$/.test(each.call ?? ""))
    .flatMap((each) => each.args.flatMap(tagsIn));
}

/** One spec's entry of the test list (contracts.md §Test list) from its facts. */
function fileEntry(file, facts) {
  const { folder, helpers } = caseLinksOf(facts.assignments);
  const moduleTags = moduleTagsOf(facts.assignments);
  // Only what pytest collects (pyproject's python_functions / python_classes): an @test it never collects is the gate's finding, not a test.
  const tests = facts.tests.filter((test) => test.collected !== false).map((test) => {
    // The kit's @test gives the title; a plain `def test_…` is listed by its name, as pytest runs it.
    const own = test.decorators.find((each) => /^test(?:\.(?:skip|fixme))?$/.test(each.name ?? ""));
    const titled = own ? (own.args[0] ?? own.kwargs.title) : undefined;
    const title = !own ? test.name : typeof titled?.value === "string" ? titled.value : titled ? `\${${titled.written}}` : "";
    const describes = test.scopes.map((scope) => decoratorOf(scope.decorators, "describe")).filter(Boolean);
    const describeTags = [...new Set([...moduleTags, ...describes.flatMap((each) => tagsIn(each.kwargs.tag))])];
    const tags = [...new Set([...describeTags, ...tagsIn(own?.kwargs.tag)])];
    // The role: the nearest @use(role=…) — the test's own, then its classes from the innermost out.
    const role = [test.decorators, ...test.scopes.map((scope) => scope.decorators).reverse()].map((decorators) => spelled(decoratorOf(decorators, "use")?.kwargs.role)).find(Boolean);
    return {
      title,
      line: test.line,
      column: test.column,
      endLine: test.endLine,
      tags,
      describeTags,
      cases: casesOf(own?.kwargs.annotation, helpers),
      scenario: scenarioOf(title) || null,
      role: role ?? null,
      locks: [...new Set([...describes.flatMap((each) => locksIn(each.kwargs.lock)), ...locksIn(own?.kwargs.lock)])],
      quarantineReason: quarantineReasonOf(facts.comments, test.line, tags),
      visualCheckpoint: /_visual_ui_test\.py$/.test(file) && tags.includes("@visual"),
      dynamicTitle: Boolean(own && (!titled || titled.dynamic || typeof titled.value !== "string")),
      declaredAs: own?.name.split(".")[1] ?? null,
      steps: test.steps.map(({ title: step, line, endLine }) => ({ title: step, line, endLine })),
      checks: test.checks.map(({ line, endLine }) => ({ line, endLine })),
    };
  });
  return { file, ...placeOf(file), caseFolder: folder, imports: importsIn(facts.imports, file), tests };
}

/**
 * The test list (scripts/pack/contracts.md §Test list): every spec under tests/, or the `files` named (paths from the
 * test home or absolute), or the texts given in `sources` ({ "<file>": "<its text>" } — a file at another revision).
 */
export function listTests({ files, sources } = {}) {
  const given = sources ? Object.keys(sources) : (files ?? listFiles(path.join(ROOT, "tests"), (file) => SPEC.test(file)));
  const rules = collectRulesOf(ROOT);
  const names = [...new Set(given.map(fromRoot))].filter((file) => SPEC.test(file) && collectsFile(file, rules)).sort();
  const textOf = (file) => sources?.[file] ?? sources?.[Object.keys(sources).find((name) => fromRoot(name) === file)] ?? fs.readFileSync(path.join(ROOT, file), "utf8");
  const texts = Object.fromEntries(names.map((file) => [file, textOf(file).replace(/\r\n?/g, "\n")]));
  // The whole list (the gate's) reads every source file with the gate's facts in the same call: its rules read them next.
  const facts = files || sources ? readFacts(texts, ROOT) : readFacts({ ...sourceTexts(), ...texts }, ROOT, { gate: true });
  return { version: 1, language, files: names.map((file) => fileEntry(file, facts[file])) };
}

/** The pack's words for `npm run help`; without Python 3.11+ the browsers row says how to get it (npm install builds .venv). */
export const helpRows = {
  typecheck: { what: "pyright on src/ and tests/ with the .venv's packages (pyproject.toml [tool.pyright])" },
  "browsers:install · browsers:install:all": {
    what: `the browser the tests need · every browser (python -m playwright install, in .venv)${pythonCommand() ? "" : ` — ${installPythonLine()}`}`,
  },
  "api:types": { what: "the app's answer models (pydantic) from its contract → src/api/clients/<app>/contract.py (datamodel-code-generator)" },
};

/** The pack's source files by kind, for its gate rules (python/files.mjs). */
export const sourceGroups = () => collectFiles();

export default {
  language,
  sourceDirs,
  layout,
  helpRows,
  gateRules,
  rulesSaid,
  sourceGroups,
  listTests,
  printRunnerList,
  argsOf,
  runTests,
  lastFailed,
  dropFromLastFailed,
  ensureBrowsers,
  installBrowsers,
  typecheck,
  dataSweep,
  standFind,
  draftSpec,
  addApp,
  apiTypes,
  // A look at a page (python/look.mjs): probe and screen:requests through the .venv's Python Playwright.
  lookAt,
  // can-fail:pick (python/spoil.mjs): a check's expectation, an expected-value line, a check line spoiled.
  expectationOf,
  statesExpected,
  spoilOf,
};
