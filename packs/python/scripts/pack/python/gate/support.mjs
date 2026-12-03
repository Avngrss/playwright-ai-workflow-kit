import fs from "node:fs";
import { core } from "../core.mjs";
import { snakeOf } from "../files.mjs";
import { factsOf, gateOf } from "./facts.mjs";

const { at, listFiles, read, registeredPlatforms } = await core("gate/context.mjs");

/**
 * The support code's wiring: the fixture chain (the root conftest's pytest_plugins, each app's fixtures and the
 * conftest that hands them to its tests), roles from the map, a sweep for every disposable fixture, baseline periods,
 * no app fixture named like a shared one — the TypeScript pack's rules (scripts/pack/ts/gate/support.mjs) on pytest.
 */

// The chain, in order (agents/rules/data-and-fixtures.md): the root conftest registers each layer after the one before
// it, and src/fixtures/test.py gives the grammar every spec imports.
const CHAIN = ["base", "reporting", "api", "auth", "data", "pages"];
const GRAMMAR = ["test", "describe", "use", "step", "expect"];

/** The plugins the root conftest registers: `pytest_plugins = [...]`, in order. */
function pluginsOf(conftest) {
  const value = factsOf(conftest).assignments.find(({ name }) => name === "pytest_plugins")?.value;
  return (value?.items ?? (value ? [value] : [])).map((each) => each.value).filter((each) => typeof each === "string");
}

/** The names a module gives: what it imports, defines or lists in __all__. */
function namesOf(file) {
  const facts = factsOf(file);
  const all = facts.assignments.find(({ name }) => name === "__all__")?.value?.items?.map((each) => each.value) ?? [];
  return new Set([...all, ...facts.imports.flatMap(({ names }) => names), ...gateOf(file).moduleNames.map(({ name }) => name)]);
}

const importsFrom = (file, module) => factsOf(file).imports.some((each) => each.level === 0 && each.module === module);

function checkFixtureChain(files, report) {
  const entry = at("src", "fixtures", "test.py");
  if (!fs.existsSync(entry)) return;
  const layerFile = (layer) => at("src", "fixtures", `${layer}.py`);
  const present = CHAIN.filter((layer) => fs.existsSync(layerFile(layer)));

  const missing = GRAMMAR.filter((name) => !namesOf(entry).has(name));
  if (missing.length) report.fail(entry, `the entry point exports ${GRAMMAR.join(", ")} — ${missing.join(", ")} missing`);

  // pytest_plugins: the kit's plugin, then the chain from its base, each layer after the one before it.
  const conftest = at("conftest.py");
  const registers = fs.existsSync(conftest);
  const plugins = registers ? pluginsOf(conftest) : [];
  const order = present.map((layer) => plugins.indexOf(`src.fixtures.${layer}`));
  if (!registers) report.fail(conftest, `missing — it registers the kit's plugin and the fixture chain: pytest_plugins = ["src.reporting.plugin", ${present.map((layer) => `"src.fixtures.${layer}"`).join(", ")}]`);
  present.forEach((layer, index) => {
    const parent = present[index - 1];
    if (registers && order[index] === -1) report.fail(conftest, `pytest_plugins does not list src.fixtures.${layer} — the chain, each layer after the one it builds on: ${present.join(" → ")}`);
    else if (registers && parent && order[index - 1] > order[index]) report.fail(conftest, `pytest_plugins lists src.fixtures.${layer} before src.fixtures.${parent} — each layer after the one it builds on: ${present.join(" → ")}`);
    if (layer !== "pages" && factsOf(layerFile(layer)).imports.some(({ module }) => /^src\.pages(\.|$)/.test(module))) report.fail(layerFile(layer), "imports Page Objects — they are wired in src/fixtures/<app>/pages.py");
  });

  // Each app's own fixtures sit on the shared ones: data.py, pages.py and test.py — the grammar from src.fixtures.test.
  for (const app of registeredPlatforms()) {
    const own = (name) => at("src", "fixtures", snakeOf(app), name);
    if (!fs.existsSync(own("test.py"))) continue; // the layout rule asks for npm run app:add
    if (!importsFrom(own("test.py"), "src.fixtures.test")) report.fail(own("test.py"), "re-exports test and expect from src.fixtures.test");
    for (const name of ["data.py", "pages.py"].filter((each) => !fs.existsSync(own(each)))) {
      report.fail(own(name), `${app}'s fixtures have no ${name} — npm run app:add -- ${app} writes it (its tests' conftest takes the fixtures from it)`);
    }
    if (fs.existsSync(own("data.py")) && factsOf(own("data.py")).imports.some(({ module }) => /^src\.pages(\.|$)/.test(module))) report.fail(own("data.py"), "imports Page Objects — they are wired in pages.py next to it");
  }
}

/**
 * pytest sees a fixture only where a conftest or a plugin registers it: an app's fixtures reach its tests through
 * tests/<layer>/<app>/conftest.py (R13 of the Python pack's design). A layer folder of an app with specs and no such
 * conftest runs its tests with none of the app's fixtures.
 */
function checkAppConftests(files, report) {
  for (const app of registeredPlatforms()) {
    const snake = snakeOf(app);
    if (!fs.existsSync(at("src", "fixtures", snake, "test.py"))) continue;
    for (const layer of ["api", "ui", "e2e"]) {
      const folder = at("tests", layer, app);
      if (!listFiles(folder, (file) => /_test\.py$/.test(file)).length) continue;
      const conftest = at("tests", layer, app, "conftest.py");
      if (!fs.existsSync(conftest)) {
        report.fail(conftest, `missing — ${app}'s fixtures reach its tests only through it: from src.fixtures.${snake}.data import * and from src.fixtures.${snake}.pages import * (npm run app:add -- ${app} writes it)`);
        continue;
      }
      const lacking = ["data", "pages"].filter((name) => fs.existsSync(at("src", "fixtures", snake, `${name}.py`)) && !importsFrom(conftest, `src.fixtures.${snake}.${name}`));
      if (lacking.length) report.fail(conftest, `does not take ${app}'s ${lacking.join(" and ")} fixtures — ${lacking.map((name) => `from src.fixtures.${snake}.${name} import *`).join(" and ")}`);
    }
  }
}

function checkRolesFromMap(files, report) {
  // Roles and the default role live in specs/project-map.md §Auth only (auth_config.py reads them) — a role list written
  // into code goes stale the day someone edits the map.
  const roleList = /\b\w*Role\w*\s*(?::\s*\w+\s*)?=\s*Literal\[\s*["'][a-z0-9-]+["']\s*,|\brole\s*:\s*Literal\[\s*["'][a-z0-9-]+["']\s*,/;
  const roleDefault = /\bdef\s+\w+\([^)]*\brole\s*(?::\s*[^=,)]+)?=\s*["'][a-z0-9-]+["']/;
  for (const file of files.support) {
    const content = gateOf(file).code;
    if (roleList.test(content) || roleDefault.test(content)) {
      report.fail(file, "roles are written into code — read them from specs/project-map.md §Auth (auth_config().roles / default_role)");
    }
  }
}

// What a cleanup.add may hold — only this run's memory: closing a page, a tab or a context, removing a route, with any
// call chain before it: `lambda: page.unroute("**/api/orders")`, `manager_page.context.close`, `tab.close`. Anything
// else changes the stand and belongs in cleanup.undo.
const IN_MEMORY_UNDO = /^(?:lambda\s*:\s*)?[\w]+(?:\.[\w]+(?:\([^()]*\))?)*\.(?:unroute|unroute_all|close)(?:\([^()]*\))?$/;

/** Each `cleanup.add(…)` of a file: its argument on one line however it is laid out, and the line it starts on. */
export function cleanupAdds(file) {
  const text = gateOf(file).code;
  return [...text.matchAll(/\bcleanup\.add\(/g)].map((match) => {
    const from = match.index + match[0].length;
    let depth = 1;
    let end = from;
    for (; end < text.length && depth > 0; end += 1) {
      if (text[end] === "(") depth += 1;
      if (text[end] === ")") depth -= 1;
    }
    return { callback: text.slice(from, end - 1).replace(/\s+/g, " ").trim(), line: text.slice(0, match.index).split("\n").length };
  });
}

/** Whether a cleanup.add argument changes the stand: anything but closing a page, tab or context, or removing a route. */
export const changesStand = (callback) => !IN_MEMORY_UNDO.test(callback);

function checkSweeps(files, report) {
  // Every disposable fixture is put back after a run cut short — its undo goes to the journal (cleanup.undo) or
  // src/data/sweeps.py names it — or that data stays on the stand for good (docs/test-strategy.md §6).
  const dataFixtures = [at("src", "fixtures", "data.py"), ...registeredPlatforms().map((app) => at("src", "fixtures", snakeOf(app), "data.py"))].filter((file) => fs.existsSync(file));
  const sweepsFile = at("src", "data", "sweeps.py");
  const sweeps = fs.existsSync(sweepsFile) ? read(sweepsFile) : "";
  for (const dataFixture of dataFixtures) {
    const code = gateOf(dataFixture).bare.split("\n");
    for (const { name, line, endLine } of gateOf(dataFixture).functions.filter(({ fixture, name }) => fixture && name.startsWith("disposable"))) {
      if (sweeps.includes(name)) continue;
      if (!/\bcleanup\.undo\(/.test(code.slice(line - 1, endLine).join("\n"))) {
        report.fail(dataFixture, `${name} creates data that a run cut short leaves on the stand — register its undo with cleanup.undo(<client>.…_undo(…)), or name it in src/data/sweeps.py`);
      }
    }
  }
  // An undo held only in memory is lost when the run is cut short: the next run cannot put it back.
  for (const file of [...files.specs, ...files.support]) {
    for (const { callback, line } of cleanupAdds(file)) {
      if (changesStand(callback)) report.warn(file, `cleanup.add at line ${line} changes the stand — a run cut short loses it; register cleanup.undo(<client>.…_undo(…)) instead`);
    }
  }
  // Every sweep names its app from the first app on — a second app then changes no entry.
  if (registeredPlatforms().length && fs.existsSync(sweepsFile)) {
    const code = gateOf(sweepsFile).code;
    const labels = (code.match(/\blabel\s*=/g) ?? []).length;
    const named = (code.match(/\bplatform\s*=/g) ?? []).length;
    if (labels > named) report.fail(sweepsFile, `${labels - named} sweep entr${labels - named === 1 ? "y names" : "ies name"} no app — every entry says platform="<app>" (the app whose API lists and deletes it)`);
  }
}

/**
 * A baseline period's figures stand only on their sign-off (agents/rules/data-and-fixtures.md §A baseline period):
 * every `baseline(…)` of a `*_baseline.py` says its closed period — it ends before today — and who checked the figures,
 * when and against what. A figure nobody checked is the app's own answer copied: it proves nothing.
 */
export function baselineProblems(text, today = new Date().toISOString().slice(0, 10)) {
  // A dict key ("from": …) or a keyword (scope=…), and the value between its own quotes.
  const quoted = (key) => new RegExp(`["']?\\b${key}\\b["']?\\s*[:=]\\s*[rRuU]?(["'])((?:(?!\\1)[^\\\\]|\\\\.)*)\\1`);
  const parts = text.split(/\bbaseline\s*\(/).slice(1);
  if (!parts.length) return ["holds no baseline(…) — a baseline period file keeps each period's signed-off figures through baseline() of src/data/baseline.py"];
  const problems = [];
  parts.forEach((part, index) => {
    const value = (key) => quoted(key).exec(part)?.[2]?.trim() ?? "";
    const [from, to, on, by, how] = ["from", "to", "on", "by", "how"].map(value);
    const where = parts.length > 1 ? `baseline period ${index + 1}` : "its baseline period";
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (!day.test(from) || !day.test(to)) problems.push(`${where} names no period — period={"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"}`);
    else if (to >= today) problems.push(`${where} ends ${to}, not before today — a baseline period is closed, so nothing new lands in it`);
    if (!day.test(on) || !by || by.includes("<") || how.split(/\s+/).filter(Boolean).length < 3 || how.includes("<")) {
      problems.push(`${where} is not signed off — signed_off={"on": "YYYY-MM-DD", "by": "<a role, never a name>", "how": "<what the figures were checked against>"}: a figure nobody checked is the app's own answer copied (agents/rules/data-and-fixtures.md §A baseline period)`);
    }
  });
  return problems;
}

function checkBaselinePeriods(files, report) {
  for (const file of files.support.filter((each) => each.endsWith("_baseline.py"))) {
    for (const problem of baselineProblems(gateOf(file).code)) report.fail(file, problem);
  }
}

// Names the shared chain and pytest-playwright already give every test. An app's fixture with one of them would replace
// it for that app's tests only — `page` without the background-error capture and the overlay handling, `auth_headers`
// without the app's sign-in — quietly.
const PLAYWRIGHT_FIXTURES = [
  "page", "context", "browser", "browser_name", "browser_type", "browser_channel", "browser_context_args", "browser_type_launch_args", "launch_browser", "new_context", "base_url", "device",
  "playwright", "is_chromium", "is_firefox", "is_webkit", "output_path", "pytestconfig", "request", "tmp_path", "tmp_path_factory", "monkeypatch", "capsys", "caplog", "storage_state",
];

const fixtureNames = (file) => gateOf(file).functions.filter(({ fixture, fnDepth }) => fixture && fnDepth === 0).map(({ name }) => name);

function checkAppFixtureNames(files, report) {
  const shared = new Set([...PLAYWRIGHT_FIXTURES, ...CHAIN.flatMap((layer) => (fs.existsSync(at("src", "fixtures", `${layer}.py`)) ? fixtureNames(at("src", "fixtures", `${layer}.py`)) : []))]);
  for (const app of registeredPlatforms()) {
    for (const kind of ["data", "pages"]) {
      const file = at("src", "fixtures", snakeOf(app), `${kind}.py`);
      if (!fs.existsSync(file)) continue;
      for (const name of fixtureNames(file).filter((entry) => shared.has(entry))) {
        report.fail(file, `${app}'s fixture '${name}' replaces the shared '${name}' — ${app}'s tests would lose what the shared one does (sign-in, error capture, overlays, cleanup). Give it a name of its own`);
      }
    }
  }
}

export const packSupportRules = [checkFixtureChain, checkAppConftests, checkRolesFromMap, checkSweeps, checkBaselinePeriods, checkAppFixtureNames];
