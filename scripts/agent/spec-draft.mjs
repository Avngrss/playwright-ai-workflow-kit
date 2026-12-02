/**
 * A test's skeleton from its plan block — the implement skill (Naming) and agents/rules/specs.md (the shape of a
 * test, Titles, Steps, Tags and annotations): the title, its tags and case link, the role when not the app's
 * default, one step per plan step in the case's words — the check step reading "verify", Setup: / Cleanup: steps as
 * the block has them — and in each step its route and expectation as comments, for the agent to replace with the
 * code. Nothing beyond the block. Core reads the block, the map and the test list (a title written already); the
 * language pack writes the skeleton into the owner's spec (`pack.draftSpec`, scripts/pack/contracts.md §Hooks). It
 * checks nothing yet — the gate says so until each step is written.
 *
 *   npm run spec:draft -- <plan> <#>
 *
 * Exit 0: written · 1: nothing written, the last line says why (a field still holding the template's
 * placeholder, a test of that title already written, …).
 */
import fs from "node:fs";
import path from "node:path";
import { caseIds, parseRoute } from "../gate/plans.mjs";
import { loadPack } from "../pack/index.mjs";
import { PLACEHOLDER, planPlace, posix } from "./plan-block.mjs";

const ROOT = process.cwd();
const USAGE = "npm run spec:draft -- <plan> <#>";
const LAYER = { API: "api", UI: "ui", E2E: "e2e" };

function stop(message) {
  console.log(`spec:draft: nothing written — ${message}`);
  process.exit(1);
}

// ── The block ──────────────────────────────────────────────────────────────────────────────────────
/** Block #n of the plan's ## Test cases: title, fields (a field's wrapped lines joined) and steps with their expect. */
function readBlock(text, number) {
  const section = /^## Test cases[ \t]*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1];
  if (section === undefined) stop('the plan has no "## Test cases" section');
  const raw = section.split(/^### /m).slice(1).find((block) => new RegExp(`^${number}\\.\\s`).test(block));
  if (!raw) stop(`the plan has no block #${number} — its blocks: ${[...section.matchAll(/^### (\d+)\./gm)].map(([, n]) => `#${n}`).join(", ") || "none yet"}`);
  const [first, ...lines] = raw.replace(/\s+$/, "").split("\n");
  const block = { title: first.replace(/^\d+\.\s*/, "").trim(), fields: [], steps: [] };
  let field = null;
  let step = null;
  for (const line of lines) {
    const named = /^- ([A-Za-z][\w ]*?(?: \(step \d+\))?):\s?(.*)$/.exec(line);
    if (named) {
      field = { key: named[1], value: named[2].trim() };
      block.fields.push(field);
      step = null;
      continue;
    }
    if (field?.key === "Steps") {
      const numbered = /^\s+(\d+)\.\s+(.*)$/.exec(line);
      const expect = /^\s+- expect:\s*(.*)$/.exec(line);
      if (numbered) block.steps.push((step = { n: Number(numbered[1]), text: numbered[2].trim(), expect: "", inExpect: false }));
      else if (expect && step) Object.assign(step, { expect: expect[1].trim(), inExpect: true });
      else if (step && line.trim()) step[step.inExpect ? "expect" : "text"] += ` ${line.trim()}`;
    } else if (field && /^\s+\S/.test(line)) field.value += ` ${line.trim()}`;
  }
  const value = (key) => block.fields.find((each) => each.key === key)?.value;
  const level = Object.fromEntries(
    (value("Level") ?? "")
      .split(/\s+·\s+/)
      .map((segment, index) => (index === 0 ? ["Level", segment] : /^(\w+):\s*(.*)$/.exec(segment)?.slice(1) ?? []))
      .filter((pair) => pair.length === 2),
  );
  const routes = block.fields.flatMap(({ key, value: line }) => {
    const route = /^Route(?: \(step (\d+)\))?$/.exec(key);
    return route ? [{ step: route[1] ? Number(route[1]) : null, line }] : [];
  });
  return { ...block, value, level, routes };
}

/** What the skeleton takes from the block, or the fields still holding the template's words. */
function draftOf(block) {
  const { level, value } = block;
  const unfilled = [];
  if (/^<Title\b/.test(block.title)) unfilled.push("the title");
  const owner = /^(API|UI|E2E)\b/.exec(level.Level ?? "")?.[1];
  if (!owner || (level.Level ?? "").startsWith(PLACEHOLDER.owner)) unfilled.push("Level (its one owner)");
  const role = /^[a-z0-9]+(?:-[a-z0-9]+)*/.exec(level.Role ?? "")?.[0];
  if (!role) unfilled.push("Role");
  if (!level.TMS || level.TMS === PLACEHOLDER.tms) unfilled.push("TMS (the case id, not yet documented, or —)");
  const severity = /Severity:\s*(Critical|Major|Minor)\b(?!\s*\|)/.exec(value("Value") ?? "")?.[1];
  // A choice left anywhere on the line ("Core | Common | …", a TMS word beside it) — a drafted block fills only what its source gives.
  if (!severity || (value("Value") ?? "").includes("|")) unfilled.push("Value · Severity · Priority");
  if (!block.routes.length || block.routes.some(({ line }) => line.startsWith(PLACEHOLDER.routeOfStep.slice(0, -1)))) unfilled.push("Route");
  if (!block.steps.length || block.steps.some(({ text, expect }) => text === PLACEHOLDER.step || expect === PLACEHOLDER.expect)) unfilled.push("Steps (each and its expect)");
  const data = value("Data");
  if (!data || data === PLACEHOLDER.data) unfilled.push("Data");
  const cleanup = value("Cleanup");
  if (!cleanup || cleanup === PLACEHOLDER.cleanup) unfilled.push("Cleanup");
  // A route naming a rule (`check: <rule>`, stand data) cites where the rule is written (plans.md §Routes).
  const checks = block.routes.map(({ line }) => parseRoute(line).check).filter(Boolean);
  const rules = value("Rules");
  if (checks.length && (!rules || rules.startsWith("<each check"))) unfilled.push(`Rules (where ${checks.join(", ")} is written — the route names it)`);
  // Any <…> left on the line — plan:block's own words or the plan template's.
  if (/<[^>]*>/.test(value("Answer steps") ?? "")) unfilled.push("Answer steps (who proves them: API, UI check, or none: <why>)");
  if (unfilled.length) stop(`block "${block.title}" still holds the plan template's words in: ${unfilled.join("; ")} — fill them from the live check first (the plan skill §5)`);
  const status = value("Status") ?? "";
  if (!/^ready/i.test(status)) stop(`"${block.title}" is ${status || "without a Status"} — only a scenario ready to implement now gets its test`);
  // Only the plan's tags — when the test runs; the folder already says its layer.
  const tags = [...new Set([...(level.Tag ?? "").replace(/\[[^\]]*\]/g, "").matchAll(/@[a-z0-9-]+/gi)].map(([tag]) => tag.toLowerCase()).filter((tag) => !["@api", "@ui", "@e2e"].includes(tag)))];
  return { title: block.title, owner, layer: LAYER[owner], role, ids: caseIds(level.TMS), tags, data, cleanup, steps: block.steps, routes: block.routes };
}

// ── The map: the app's default role, its case link ────────────────────────────────────────────────
const mapText = () => {
  const file = path.join(ROOT, "specs", "project-map.md");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
};

/** The app's ```auth block as key → values (src/setup/map-block.ts): its own, else the one without `platform:`. */
function authBlock(app) {
  const blocks = [...mapText().matchAll(/```auth\n([\s\S]*?)```/g)].map(([, body]) => {
    const entries = new Map();
    for (const line of body.split("\n").map((each) => each.trim()).filter((each) => each && !each.startsWith("#") && each.includes(":"))) {
      const at = line.indexOf(":");
      const key = line.slice(0, at).trim();
      entries.set(key, [...(entries.get(key) ?? []), line.slice(at + 1).trim()]);
    }
    return entries;
  });
  return blocks.find((block) => block.get("platform")?.[0] === app) ?? blocks.find((block) => !block.has("platform"));
}

/** The role a test runs as without test.use — src/setup/auth/auth-config.ts's defaultRole, `sign-in like` followed. */
function defaultRoleOf(app) {
  const chain = [];
  for (let name = app; name && !chain.some(({ platform }) => platform === name); ) {
    const block = authBlock(name);
    if (!block) break;
    chain.push({ platform: name, block });
    name = block.get("sign-in like")?.[0];
  }
  const one = (key) => chain.map(({ block }) => block.get(key)?.[0]).find((each) => each !== undefined);
  const listed = (one("roles") ?? "").split(",").map((role) => role.trim()).filter(Boolean);
  const signsIn = [one("ui"), one("api")].some((mode) => mode !== undefined && mode !== "none");
  const accounts = chain.flatMap(({ block }) => [...block.keys()].map((key) => /^login ([a-z0-9-]+)$/.exec(key)?.[1]).filter(Boolean));
  return one("default role") ?? listed[0] ?? (signsIn ? "user" : accounts[0]) ?? "none";
}

async function main(argv) {
  const [given, number, ...rest] = argv;
  if (!given || !/^\d+$/.test(number ?? "") || rest.length) stop(`name the plan and the block's number\n${USAGE}`);
  const place = planPlace(given);
  if (!place) stop(`${posix(given)} is not a plan — specs/<app>/<area>/<feature>/<feature>.md, or a journey's specs/e2e/<app>/<area>/<journey>.md`);
  if (!fs.existsSync(path.join(ROOT, place.file))) stop(`no plan at ${place.file}`);
  const plan = fs.readFileSync(path.join(ROOT, place.file), "utf8").replace(/\r\n/g, "\n");
  const draft = draftOf(readBlock(plan, Number(number)));
  const app = place.platform;
  const pack = await loadPack(ROOT);

  if (place.kind === "journey" && draft.owner !== "E2E") stop(`a journey plan's scenario is E2E — "${draft.title}" says ${draft.owner}`);
  if (place.kind === "feature" && draft.owner === "E2E") stop(`an E2E scenario has a journey plan of its own (specs/e2e/${app}/${place.area}/<journey>.md) and its spec tests/e2e/${app}/${place.area}/<journey>${pack.layout.specSuffix("e2e")} (agents/rules/plans.md §E2E journeys)`);

  // A scenario's test is written once: never again in its own spec, nor anywhere else in the app. A
  // screenshot checkpoint in its own -visual spec is not a second test of it (agents/rules/specs.md).
  for (const entry of pack.listTests().files.filter((each) => each.app === app && ["api", "ui", "e2e"].includes(each.layer))) {
    const tests = entry.tests.filter(({ visualCheckpoint, declaredAs }) => !visualCheckpoint && !declaredAs);
    if (tests.some(({ title }) => title === draft.title)) stop(`"${draft.title}" is written already — ${entry.file}`);
  }

  // The skeleton in the test language (scripts/pack/contracts.md §Hooks).
  const written = pack.draftSpec({ draft, place, plan, app, defaultRole: defaultRoleOf(app) });
  if (written.stop) stop(written.stop);
  const full = path.join(ROOT, written.spec);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, written.text);
  console.log(
    [
      `spec:draft — #${number} "${draft.title}" → ${written.spec} (${written.where}${draft.role === defaultRoleOf(app) ? "" : `, as ${draft.role}`})`,
      "",
      written.test,
      "",
      ...written.notes.map((note) => `! ${note}`),
      ...written.routeNotes.map((note) => `· ${note}`),
      `Next: write each step — its comments name the route and what it proves; the code replaces them. Until then qa:gate fails the test (still a skeleton, checks nothing, its route).`,
    ].join("\n"),
  );
}

await main(process.argv.slice(2));
