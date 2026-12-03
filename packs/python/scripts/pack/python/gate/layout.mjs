import fs from "node:fs";
import path from "node:path";
import { core } from "../core.mjs";
import { appOfPath, PER_APP_KINDS, snakeOf } from "../files.mjs";
import { factsOf } from "./facts.mjs";

const { at, listFiles, registeredPlatforms } = await core("gate/context.mjs");

/**
 * Where the Python pack's support code lives (scripts/gate/layout.mjs places plans and specs): one home per kind under
 * src/, each kind of an app under that app's snake_case folder, every app with its own fixtures, and no app's code
 * reaching another's — the TypeScript pack's rules (scripts/pack/ts/gate/layout.mjs) with Python's file names.
 */

// One home per kind of support code (agents/rules/code.md "The same thing twice"): a <platform> (or shared) folder
// where the kind is product-specific, the kind in the file name. A package's __init__.py anywhere.
const SOURCE_LAYOUT = [
  /^api\/clients\/[a-z0-9_]+\/(?:[a-z0-9_]+_client|contract)\.py$/,
  /^pages\/[a-z0-9_]+\/[a-z0-9_]+_page\.py$/,
  /^components\/[a-z0-9_]+\/[a-z0-9_]+_component\.py$/,
  /^data\/(builders|generators|datasets)\/[a-z0-9_]+\/[a-z0-9_]+_(builder|generator|dataset)\.py$/,
  // A baseline period's signed-off figures (agents/rules/data-and-fixtures.md §A baseline period) and baseline() itself.
  /^data\/datasets\/[a-z0-9_]+\/[a-z0-9_]+_baseline\.py$/,
  /^data\/(sweeps|baseline)\.py$/,
  /^assertions\/[a-z0-9_]+\/[a-z0-9_]+\.py$/,
  /^setup\/([a-z0-9_]+\/)?[a-z0-9_]+\.py$/,
  /^fixtures\/[a-z0-9_]+\.py$/,
  /^fixtures\/[a-z0-9_]+\/[a-z0-9_]+\.py$/,
  /^(reporting|logging|security)\/[a-z0-9_]+\.py$/,
  /(^|\/)__init__\.py$/,
  /(^|\/)py\.typed$/,
];

function checkSourceLayout(files, report) {
  for (const file of listFiles(at("src"))) {
    const relative = path.relative(at("src"), file).split(path.sep).join("/");
    if (!SOURCE_LAYOUT.some((pattern) => pattern.test(relative))) {
      report.fail(
        file,
        "outside the support-code layout — api/clients/<platform>/*_client.py, pages/<platform>/*_page.py, " +
          "components/<platform>/*_component.py, data/builders|generators|datasets/<platform>/ (generators and datasets no app owns: shared/; a baseline period: datasets/<platform>/*_baseline.py), data/sweeps.py, " +
          "assertions/<shared|platform>/, setup/, fixtures/*.py, fixtures/<platform>/*.py; no utils/, helpers/ or other folders (agents/rules/code.md)",
      );
    }
  }
}

function checkSupportFolders(files, report) {
  // An app folder of tests/ and specs/ the map does not list is core's finding (scripts/gate/layout.mjs).
  const apps = registeredPlatforms();
  if (apps.length === 0) return;
  const folders = apps.map(snakeOf);

  // Page Objects, clients, builders and an app's own setup open that app's pages and call its API: they live under it.
  // Only components (a design system several apps share), assertions/shared/ and values no app owns
  // (data/generators|datasets/shared/) may sit in a folder of their own.
  for (const file of listFiles(at("src"), (name) => name.endsWith(".py"))) {
    const parts = path.relative(at("src"), file).split(path.sep);
    const kind = PER_APP_KINDS.filter(([first]) => first !== "assertions" && first !== "components").find((segments) => segments.every((segment, index) => parts[index] === segment));
    if (!kind || parts.length <= kind.length + 1) continue;
    const folder = parts[kind.length];
    if (kind[0] === "setup" && folder === "auth") continue;
    if (folder === "shared" && (kind[1] === "generators" || kind[1] === "datasets")) continue;
    if (!folders.includes(folder)) {
      report.fail(file, `folder '${folder}' is not an app of specs/project-map.md §Apps and services (apps: ${folders.join(", ")}) — ${kind.join("/")} live under their app (src/${kind.join("/")}/<app>/); only components several apps share get a folder of their own (src/components/<library>/), and values no app owns go to data/generators/shared/ or data/datasets/shared/`);
    }
  }
  // Every app has its own fixtures from the start, so its specs import the same `test` forever.
  for (const app of apps.filter((slug) => !fs.existsSync(at("src", "fixtures", snakeOf(slug), "test.py")))) {
    report.fail(at("specs", "project-map.md"), `app '${app}' has no fixtures of its own — npm run app:add -- ${app} creates src/fixtures/${snakeOf(app)}/ (its specs import test from there)`);
  }
}

/** What a file imports from the test home: each import as written (`src.pages.shop.cart_page`) and the file or folder it names. */
function importsOf(file) {
  const found = [];
  const dir = path.dirname(file);
  for (const { module, level, names } of factsOf(file).imports) {
    let base;
    if (level === 0) {
      if (module !== "src" && !module.startsWith("src.")) continue;
      base = at(...module.split("."));
    } else base = path.resolve(dir, ...Array(level - 1).fill(".."), ...(module ? module.split(".") : []));
    const spec = level === 0 ? module : `${".".repeat(level)}${module}`;
    // `from src.pages.shop import cart_page` names a module of a package: its file when there is one.
    const named = names.map((name) => path.join(base, name)).filter((each) => fs.existsSync(`${each}.py`));
    if (named.length) found.push(...named.map((target) => ({ spec, target: `${target}.py` })));
    else found.push({ spec, target: fs.existsSync(`${base}.py`) ? `${base}.py` : base });
  }
  return found;
}

const SHARED_TEST = at("src", "fixtures", "test.py");

function checkAppBoundaries(files, report) {
  // From the first app on, everything of an app stays with it: a test of app X runs on X's address with X's session,
  // so another app's Page Object, client or fixture would open X's pages with the other app's paths. Its specs take
  // `test` from X's own fixtures — the ones only X's tests see.
  const apps = registeredPlatforms();
  if (apps.length === 0) return;
  const source = listFiles(at("src"), (file) => file.endsWith(".py"));
  const appCode = [...files.specs, ...files.conftests, ...source].map((file) => [file, appOfPath(file, apps)]).filter(([, app]) => app);
  for (const [file, app] of appCode) {
    for (const { spec, target } of importsOf(file)) {
      const other = appOfPath(target, apps);
      if (other && other !== app) {
        report.fail(file, `code of app '${app}' imports "${spec}" — code of app '${other}'. A test, Page Object or client of one app uses only its own app's code (src/<kind>/${snakeOf(app)}/…) and the shared folders`);
      }
      if (/_test\.py$/.test(file) && target === SHARED_TEST) {
        report.fail(file, `a test of '${app}' takes test from the shared chain — from src.fixtures.${snakeOf(app)}.test import test, expect (its app's fixtures; npm run app:add -- ${app} creates them)`);
      }
    }
  }
  // The shared chain is the same for every app: product code in it would reach every app's tests. Other shared code
  // (a design-system component, assertions/shared/, data/…/shared/) serves every app the same way, so it depends on none.
  for (const file of source.filter((name) => !appOfPath(name, apps))) {
    const chain = path.dirname(file) === at("src", "fixtures");
    for (const { spec, target } of importsOf(file)) {
      const owner = appOfPath(target, apps);
      if (owner && chain) report.fail(file, `the shared fixture chain imports "${spec}" — code of app '${owner}'. An app's fixtures go to src/fixtures/${snakeOf(owner)}/ (data.py, pages.py), never edited into the shared chain`);
      else if (owner) report.fail(file, `shared code imports "${spec}" — code of app '${owner}'. Shared code serves every app and depends on none: what it needs moves to a shared home too, or the file moves under ${snakeOf(owner)}`);
    }
  }
}

export const packLayoutRules = [checkSupportFolders, checkAppBoundaries, checkSourceLayout];
