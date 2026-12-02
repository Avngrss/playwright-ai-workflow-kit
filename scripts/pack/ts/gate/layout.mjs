import fs from "node:fs";
import path from "node:path";
import { at, listFiles, read, registeredPlatforms } from "../../../gate/context.mjs";
import { appOfPath, PER_APP_KINDS } from "../files.mjs";

/**
 * Where the TypeScript pack's support code lives (scripts/gate/layout.mjs places plans and specs): one home per kind
 * under src/, each kind of an app under that app, every app with its own fixtures, and no app's code reaching
 * another's.
 */

// One home per kind of support code (agents/rules/code.md "The same thing twice"): a <platform>
// (or shared) folder where the kind is product-specific, the kind in the file name.
const SOURCE_LAYOUT = [
  /^api\/clients\/[a-z0-9-]+\/[a-z0-9-]+\.client\.ts$/,
  /^pages\/[a-z0-9-]+\/[a-z0-9-]+\.page\.ts$/,
  /^components\/[a-z0-9-]+\/[a-z0-9-]+\.component\.ts$/,
  /^data\/(builders|generators|datasets)\/[a-z0-9-]+\/[a-z0-9-]+\.(builder|generator|dataset)\.ts$/,
  // A baseline period's signed-off figures (agents/rules/data-and-fixtures.md §A baseline period) and baseline() itself.
  /^data\/datasets\/[a-z0-9-]+\/[a-z0-9-]+\.baseline\.ts$/,
  /^data\/(sweeps|baseline)\.ts$/,
  /^assertions\/[a-z0-9-]+\/[a-z0-9-]+\.ts$/,
  /^setup\/([a-z0-9-]+\/)?[a-z0-9.-]+\.ts$/,
  /^fixtures\/([a-z0-9-]+\.fixture|test)\.ts$/,
  /^fixtures\/[a-z0-9-]+\/([a-z0-9-]+\.fixture|test)\.ts$/,
  /^(reporting|logging|security)\/[a-z0-9.-]+\.ts$/,
  // The report's categories, plain JavaScript for allurerc.mjs to import.
  /^reporting\/[a-z0-9.-]+\.mjs$/,
];

function checkSourceLayout(files, report) {
  for (const file of listFiles(at("src"))) {
    const relative = path.relative(at("src"), file).split(path.sep).join("/");
    if (!SOURCE_LAYOUT.some((pattern) => pattern.test(relative))) {
      report.fail(
        file,
        "outside the support-code layout — api/clients/<platform>/*.client.ts, pages/<platform>/*.page.ts, " +
          "components/<platform>/*.component.ts, data/builders|generators|datasets/<platform>/ (generators and datasets no app owns: shared/; a baseline period: datasets/<platform>/*.baseline.ts), data/sweeps.ts, " +
          "assertions/<shared|platform>/, setup/, fixtures/*.fixture.ts, fixtures/<platform>/*.fixture.ts; no utils/, helpers/ or other folders (agents/rules/code.md)",
      );
    }
  }
}

function checkSupportFolders(files, report) {
  // An app folder of tests/ and specs/ the map does not list is core's finding (scripts/gate/layout.mjs).
  const apps = registeredPlatforms();
  if (apps.length === 0) return;

  // Page Objects, clients, builders and an app's own setup open that app's pages and call its API:
  // they live under it. Only components (locators inside a root — a design system several apps
  // share), assertions/shared/ and values no app owns (data/generators|datasets/shared/) may sit in a
  // folder of their own.
  for (const file of listFiles(at("src"), (name) => name.endsWith(".ts"))) {
    const parts = path.relative(at("src"), file).split(path.sep);
    const kind = PER_APP_KINDS.filter(([first]) => first !== "assertions" && first !== "components").find((segments) => segments.every((segment, index) => parts[index] === segment));
    if (!kind || parts.length <= kind.length + 1) continue;
    const folder = parts[kind.length];
    if (kind[0] === "setup" && folder === "auth") continue;
    if (folder === "shared" && (kind[1] === "generators" || kind[1] === "datasets")) continue;
    if (!apps.includes(folder)) {
      report.fail(file, `folder '${folder}' is not an app of specs/project-map.md §Apps and services (apps: ${apps.join(", ")}) — ${kind.join("/")} live under their app (src/${kind.join("/")}/<app>/); only components several apps share get a folder of their own (src/components/<library>/), and values no app owns go to data/generators/shared/ or data/datasets/shared/`);
    }
  }
  // Every app has its own fixtures from the start, so its specs import the same `test` forever.
  for (const app of apps.filter((slug) => !fs.existsSync(at("src", "fixtures", slug, "test.ts")))) {
    report.fail(at("specs", "project-map.md"), `app '${app}' has no fixtures of its own — npm run app:add -- ${app} creates src/fixtures/${app}/ (its specs import test from there)`);
  }
}

/** What a file imports: each local name with the file or folder it comes from (packages left out). */
function importsOf(file) {
  const found = [];
  for (const match of read(file).matchAll(/import\s+(?:type\s+)?([\w\s{},*]*?)\s*from\s*["']([^"']+)["']/g)) {
    const [, names, spec] = match;
    const target = spec.startsWith("src/") ? at(...spec.split("/")) : spec.startsWith(".") ? path.resolve(path.dirname(file), spec) : undefined;
    if (!target) continue;
    const locals = names.replace(/[{}]/g, ",").split(",").map((name) => name.trim().split(/\s+as\s+/).pop().replace(/^type\s+/, "").trim()).filter((name) => /^\w+$/.test(name));
    found.push({ spec, target, locals });
  }
  return found;
}

const SHARED_TEST = at("src", "fixtures", "test");

function checkAppBoundaries(files, report) {
  // From the first app on, everything of an app stays with it: a test of app X runs on X's address
  // with X's session, so another app's Page Object, client or fixture would open X's pages with the
  // other app's paths. Its specs take `test` from X's own fixtures — the ones only X's tests see.
  const apps = registeredPlatforms();
  if (apps.length === 0) return;
  const appCode = [...files.specs, ...listFiles(at("src"), (file) => file.endsWith(".ts"))].map((file) => [file, appOfPath(file, apps)]).filter(([, app]) => app);
  for (const [file, app] of appCode) {
    for (const { spec, target } of importsOf(file)) {
      const other = appOfPath(target, apps);
      if (other && other !== app) {
        report.fail(file, `code of app '${app}' imports "${spec}" — code of app '${other}'. A test, Page Object or client of one app uses only its own app's code (src/<kind>/${app}/…) and the shared folders`);
      }
      if (file.endsWith(".spec.ts") && target === SHARED_TEST) {
        report.fail(file, `a test of '${app}' takes test from the shared chain — import { test, expect } from "src/fixtures/${app}/test" (its app's fixtures; npm run app:add -- ${app} creates them)`);
      }
    }
  }
  // The shared chain is the same for every app: product code in it would reach every app's tests.
  // Other shared code (a design-system component, assertions/shared/, data/…/shared/) serves every
  // app the same way, so it depends on none.
  for (const file of listFiles(at("src"), (name) => name.endsWith(".ts")).filter((name) => !appOfPath(name, apps))) {
    const chain = path.dirname(file) === at("src", "fixtures");
    for (const { spec, target } of importsOf(file)) {
      const owner = appOfPath(target, apps);
      if (owner && chain) report.fail(file, `the shared fixture chain imports "${spec}" — code of app '${owner}'. An app's fixtures go to src/fixtures/${owner}/ (data.fixture.ts, pages.fixture.ts), never edited into the shared chain`);
      else if (owner) report.fail(file, `shared code imports "${spec}" — code of app '${owner}'. Shared code serves every app and depends on none: what it needs moves to a shared home too, or the file moves under ${owner}`);
    }
  }
}

export const packLayoutRules = [checkSupportFolders, checkAppBoundaries, checkSourceLayout];
