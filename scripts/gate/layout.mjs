import fs from "node:fs";
import path from "node:path";
import { at, listFiles, registeredPlatforms, SPECS_OWN_FILES, specsIn } from "./context.mjs";

/**
 * Where things live — the folder scheme, mirrored between specs/ and tests/:
 *
 *   specs/<platform>/<area>/<feature>/<feature>.md          feature plan (API + UI rows)
 *   specs/e2e/<platform>/<area>/<journey>.md                E2E journey plan
 *   tests/api/<platform>/<area>/<feature>/<feature>.api.spec.ts
 *   tests/ui/<platform>/<area>/<feature>/<feature>.ui.spec.ts
 *   tests/e2e/<platform>/<area>/<journey>.e2e.spec.ts
 *   tests/smoke/stand.smoke.spec.ts                         the template's "is the stand alive?" (the map's alive: lines)
 *   tests/smoke/sign-in.smoke.spec.ts                       the template's account checks — the only other smoke file
 *
 * <platform> = product/app (crm, order-desk), <area> = a product area grouping features (account),
 * <feature> = one feature/tab/section of it (addresses). E2E has no <feature> level: a journey
 * crosses several features of one area by definition.
 *
 * Specs are read from the test list (ctx.testList), their file suffix and the template's smoke files from the language pack
 * (pack.layout); where support code lives is the pack's own rule (scripts/pack/ts/gate/layout.mjs).
 */

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GENERIC_NAMES = new Set(["misc", "common", "shared", "all", "other", "temp", "helpers", "tests"]);

function checkSegments(report, file, segments) {
  for (const segment of segments) {
    if (!KEBAB.test(segment)) report.fail(file, `folder '${segment}' must be kebab-case`);
    if (GENERIC_NAMES.has(segment)) report.fail(file, `generic folder name '${segment}' — name the product area or feature`);
  }
}

/** The file is named after its folder: `<feature>.md`, or `<feature>-<more>.md`. */
function namedAfter(stem, folder) {
  return stem === folder || stem.startsWith(`${folder}-`);
}

function checkPlans(files, report) {
  const specsDir = at("specs");
  if (!fs.existsSync(specsDir)) return;

  for (const entry of fs.readdirSync(specsDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".md") && !SPECS_OWN_FILES.has(entry.name)) {
      report.fail(path.join(specsDir, entry.name), "a feature plan lives at specs/<platform>/<area>/<feature>/<feature>.md, not flat in specs/");
    }
    if (!entry.isDirectory()) continue;

    const e2e = entry.name === "e2e";
    const plans = listFiles(path.join(specsDir, entry.name), (file) => file.endsWith(".md"));
    if (!e2e && plans.length === 0) report.fail(null, `specs/${entry.name}/ holds no plan — remove the empty platform folder`);

    for (const plan of plans) {
      const parts = path.relative(e2e ? path.join(specsDir, "e2e") : specsDir, plan).split(path.sep);
      const shape = e2e ? "specs/e2e/<platform>/<area>/<journey>.md" : "specs/<platform>/<area>/<feature>/<feature>.md";
      if (parts.length !== (e2e ? 3 : 4)) {
        report.fail(plan, `a plan lives at ${shape} (exactly that depth)`);
        continue;
      }
      checkSegments(report, plan, parts.slice(0, -1));
      const folder = parts[parts.length - 2];
      if (!e2e && !namedAfter(parts[parts.length - 1].slice(0, -3), folder)) {
        report.fail(plan, `the plan is named after its feature folder: ${folder}.md or ${folder}-<more>.md`);
      }
    }
  }
}

function checkSpecPlacement(_files, report, { testList, pack }) {
  for (const layer of ["api", "ui", "e2e"]) {
    const suffix = pack.layout.specSuffix(layer);
    const e2e = layer === "e2e";
    const shape = e2e ? `tests/e2e/<platform>/<area>/<journey>${suffix}` : `tests/${layer}/<platform>/<area>/<feature>/<feature>${suffix}`;

    for (const { path: spec, parts: [, ...parts] } of specsIn(testList, layer)) {
      if (parts.length !== (e2e ? 3 : 4)) {
        report.fail(spec, `a ${layer.toUpperCase()} spec lives at ${shape} (exactly that depth)`);
        continue;
      }
      const fileName = parts[parts.length - 1];
      checkSegments(report, spec, parts.slice(0, -1));
      if (!fileName.endsWith(suffix)) report.fail(spec, `the file name ends with ${suffix}`);
      const folder = parts[parts.length - 2];
      if (!e2e && !namedAfter(pack.layout.nameOf(fileName.slice(0, -suffix.length)), folder)) {
        report.fail(spec, `the spec is named after its feature folder: ${folder}${suffix} or ${folder}-<more>${suffix}`);
      }
    }
  }

  for (const { path: spec, parts: [, ...parts] } of specsIn(testList, "smoke")) {
    if (parts.length === 1 && pack.layout.smokeFiles.includes(parts[0])) continue; // the template's, app-wide
    // Smoke is the template's stand and account checks; a feature joins it with one test of its own tagged @smoke (§Smoke).
    report.fail(spec, "smoke has no files of its own besides the template's stand and sign-in checks — a feature joins smoke with one of its own API or UI tests tagged @smoke (specs/project-map.md §Smoke)");
  }
}

function checkSessionFiles(files, report) {
  // listFiles skips state/ — the one place sessions are kept (gitignored).
  for (const file of listFiles(at(), (name) => /(?:storage-state|storageState)\.json$/i.test(name))) {
    report.fail(file, "a saved browser session outside state/ — sessions are kept only in the gitignored state/ folder");
  }
}

function checkPlatformFolders(_files, report, { testList }) {
  // Each app runs in its own Playwright projects, built from the map: a folder naming an app the map
  // does not list belongs to no project, and its tests would silently never run.
  const apps = registeredPlatforms();
  if (apps.length === 0) return;
  const appOf = (file, root) => path.relative(root, file).split(path.sep)[0];
  const placed = [
    ...["api", "ui", "e2e"].flatMap((layer) => specsIn(testList, layer).map(({ path: spec, parts }) => [spec, parts[1]])),
    ...listFiles(at("specs"), (file) => file.endsWith(".md") && !SPECS_OWN_FILES.has(path.basename(file))).map((plan) => [plan, appOf(plan, at("specs")) === "e2e" ? appOf(plan, at("specs", "e2e")) : appOf(plan, at("specs"))]),
  ];
  for (const [file, app] of placed) {
    if (!apps.includes(app)) report.fail(file, `app folder '${app}' is not in specs/project-map.md §Apps and services (apps: ${apps.join(", ")}) — its tests would run in no project`);
  }
  // Support code under its app, and every app's own fixtures: the language pack's (scripts/pack/ts/gate/layout.mjs).
}

export const layoutRules = [checkPlans, checkSpecPlacement, checkPlatformFolders, checkSessionFiles];
