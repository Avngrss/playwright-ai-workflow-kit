import fs from "node:fs";
import { at, read, specsIn } from "./context.mjs";

/**
 * What every test declares, read from the test list (ctx.testList): its scope tag, and smoke kept to one dependable
 * test per feature under the app's first account. What only the spec's source tells (a tag anywhere in the file,
 * quarantine reasons, hooks, mocks, case links, a skeleton left) is the language pack's (scripts/pack/ts/gate/specs.mjs).
 */

// The suite's own vocabulary; anything else must be registered in specs/project-map.md §Allowed tags.
// A tag says only when a test runs: its scope (@regression, after every deploy), a quarantine (@wip, @flaky) and
// @smoke. The folder already says the layer, so the old layer tags (@api, @ui, @e2e) are still accepted but no
// longer needed. The browser, phone and screenshot runs (@visual, @cross-browser, @responsive) are the map's own.
export const LAYER_TAGS = ["@api", "@ui", "@e2e"];
const SCOPE_TAGS = ["@regression"];
const QUARANTINE_TAGS = ["@wip", "@flaky"];
const BUILT_IN_TAGS = [...LAYER_TAGS, "@smoke", ...SCOPE_TAGS, ...QUARANTINE_TAGS];
export const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The `code` values in the first column of a table in the map's section (prose examples do not count). */
export function registered(sectionTitle) {
  const map = at("specs", "project-map.md");
  if (!fs.existsSync(map)) return [];
  const heading = sectionTitle.replace(/[()]/g, "\\$&");
  const section = new RegExp(`^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(read(map).replace(/\r\n/g, "\n"))?.[1] ?? "";
  const firstCells = section.split("\n").filter((line) => line.startsWith("|")).map((line) => line.split("|")[1] ?? "");
  return firstCells.flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].toLowerCase()));
}

export const registeredTags = () => new Set([...BUILT_IN_TAGS, ...registered("Allowed tags").filter((value) => value.startsWith("@"))]);

function checkScopeTags(_files, report, { testList }) {
  // Every test on its own, with what its describes give it: one without a scope tag never runs in test:regression.
  for (const spec of specsIn(testList, "api", "ui", "e2e")) {
    for (const { title, tags } of spec.tests) {
      if (![...SCOPE_TAGS, ...QUARANTINE_TAGS].some((tag) => tags.includes(tag))) {
        report.fail(spec.path, `"${title}" has no scope tag — add @regression (runs after every deploy), or quarantine with @wip / @flaky (without it test:regression never runs it)`);
      }
    }
  }
}

/** The app's first account — the role its ```auth block lists first (`user` when it lists none), following `sign-in like`. */
function firstRoleOf(app, seen = []) {
  const map = at("specs", "project-map.md");
  if (!fs.existsSync(map)) return "user";
  const blocks = [...read(map).replace(/\r\n/g, "\n").matchAll(/```auth\n([\s\S]*?)```/g)].map((match) => match[1]);
  const block = blocks.find((text) => new RegExp(`^platform:\\s*${app}\\s*$`, "m").test(text)) ?? "";
  const roles = /^roles:\s*([^,\n]+)/m.exec(block)?.[1]?.trim();
  const like = /^sign-in like:\s*(\S+)/m.exec(block)?.[1];
  if (roles) return roles;
  return like && !seen.includes(like) ? firstRoleOf(like, [...seen, app]) : "user";
}

function checkSmokeTests(_files, report, { testList }) {
  // Smoke = the template's sign-in check + at most one test per feature: its main scenario, under
  // the app's first account, tagged @smoke besides @regression (the plan skill, Smoke). It may be many
  // tests across many features — never more per feature, never a role of its own.
  const perFeature = new Map();
  for (const spec of specsIn(testList, "api", "ui")) {
    const [, app, area, feature] = spec.parts;
    for (const { title, tags, role } of spec.tests.filter(({ tags }) => tags.includes("@smoke"))) {
      const key = `${app}/${area}/${feature}`;
      perFeature.set(key, [...(perFeature.get(key) ?? []), [spec.path, title]]);
      if (tags.includes("@wip") || tags.includes("@flaky")) report.fail(spec.path, `"${title}" is quarantined — smoke must be dependable; drop @smoke until it is healed`);
      if (!tags.includes("@regression")) report.fail(spec.path, `"${title}" is in smoke and still a regression test — tag it @regression too`);
      if (role && role !== "none" && role !== firstRoleOf(app)) {
        report.fail(spec.path, `"${title}" runs as role "${role}" — smoke signs in only the app's first account (${firstRoleOf(app)}); a role's feature is checked by its regression`);
      }
    }
  }
  for (const [feature, tests] of perFeature) {
    if (tests.length > 1) report.fail(tests[0][0], `${feature} has ${tests.length} smoke tests (${tests.map(([, title]) => `"${title}"`).join(", ")}) — a feature has one: its main scenario`);
  }
}

export const specRules = [checkScopeTags, checkSmokeTests];
