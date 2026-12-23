/**
 * A plan's next case block — the plan template (agents/rules/plans.md §Plan body, its "### 1."
 * block) in its exact shape: every field line, what the call gives filled in, the rest the template's
 * own <…> and choices for the agent to fill from the live check. Appended at the end of the plan's
 * `## Test cases`, numbered after the last block; no other line of the plan changes. Any source (a TMS
 * case, a ticket, a doc, the engineer's words, a bug) ends as this block.
 *
 *   npm run plan:block -- <plan> --title "<title>" [--tms <id>[,<id>…]] [--owner API|UI|E2E] [--why "<≤ 8 words>"] [--role <slug>] [--tag <tag>…] [--rules "<source>"] [--steps "<step>" …]
 *
 *   --title  the outcome in one sentence; with --tms the case id goes first ("TC-101 · …", a scenario "S2 · …" → "TC-101 · S2 · …")
 *   --tms    the case(s) it proves, the first one naming it; then Why is "case <id>" — never in a plan
 *            built from TMS cases (its header's `- Cases:`): a case's block there comes from --case
 *   --owner  its one owner; --why the reason on its Level line — where the result is
 *   --role   a role of specs/project-map.md
 *   --tag    a tag besides @regression on its Level line (@smoke, @cross-browser, @responsive); once per tag
 *   --rules  the rule a route checks (a route with `check:`), its strength and where it is written — "`totalsAddUp`
 *            (consistency) — PRD §Reports": the block's Rules line; without it the block has none
 *            (agents/rules/plans.md §Routes: stand data only, "How strongly")
 *   --steps  one argument per step, in the case's words; a scenario of several steps gets one "Route (step <n>)" line per step
 *
 * Drafted from a source the agent saved — a TMS case or a confirmed bug (scripts/agent/plan-draft.mjs,
 * loaded only for these calls):
 *
 *   npm run plan:block -- <plan> --case state/sources/<id>.json [--scenario S<k> --title "<what it proves>" [--take <n>[-<m>]]] [--owner …] [--why …] [--role …] [--tag …] [--rules …]
 *   npm run plan:block -- <plan> --bug state/sources/<id>.json [--title "<the outcome it expects>"] [--owner …] [--why …] [--role …] [--tag …] [--rules …]
 *
 * A plan that does not exist yet starts with --new — the template's header and its empty sections in its order
 * (agents/rules/plans.md §Plan body): Owners, Scope, Feature Targets (the app's rows of the map's "## Apps and
 * services"), Auth (the roles of the app's ```auth block), Test cases, Browsers, phone, screenshots (an app with a UI
 * row), Not now, Manual case corrections, Change log (today's "new plan" line), the API and UI briefs — a journey plan
 * its Feature Targets, Auth, the case sections and its E2E brief. The agent fills their <…> and choices, then adds
 * the blocks as above. It refuses a plan that exists.
 *
 *   npm run plan:block -- <plan> --new --title "<feature title>" [--app <app>] [--ticket <id>] [--cases "<TMS> <links>"]
 *
 *   --title   the heading "# <Area> — <title>", the Area from the plan's folder (a title holding " — " is the heading
 *             whole; a journey plan: "# <title>")
 *   --app     the map's platform for Feature Targets and Auth; default the plan path's platform
 *   --ticket, --cases  the Ticket and Cases lines; without them the template's choices stay for the agent
 *
 * Exit 0: added · 1: nothing written, the last line says why.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The template's own words for what the call does not give — spec:draft refuses a block still holding one. */
export const PLACEHOLDER = {
  owner: "API | UI | E2E",
  why: "<why this owner: where the result is, ≤ 8 words>",
  role: "<slug>",
  tms: "<case id | not yet documented | —>",
  route: "<one line, docs/Layer Routing Algorithm.md §7 — e.g. intercept POST /api/orders → 201 · id, total · screen list=value, toast=text>",
  routeOfStep: "<one line, docs/Layer Routing Algorithm.md §7>",
  value: "Core | Common | Rare | — · Severity: Critical | Major | Minor · Priority: P1 | P2 | P3",
  basis: "<the basis in ≤ 8 words>",
  data: 'none | stand | baseline period | API setup | UI setup | mocked — <what; an illustration: case says "<value>" → <the criterion>>',
  rules: "<each check: rule of the routes — `<rule>` (exact | invariant | consistency | structure) — where it is written: the case, the PRD, a doc>",
  answer: "<API: the answer's own fields — an API scenario of the case | UI check: the answer against the screen — this block listens to it>",
  preconditions: "<what must exist | none>",
  step: "<what the person or the client does>",
  expect: "<the observable outcome that proves THIS scenario — the answer's fields and what the screen shows, as its route names them>",
  cleanup: "<what is removed and how | none>",
};

export const USAGE = [
  'npm run plan:block -- <plan> --title "<title>" [--tms <id>] [--owner API|UI|E2E] [--why "<≤ 8 words>"] [--role <slug>] [--tag <tag>…] [--rules "<source>"] [--steps "<step>" …]',
  'npm run plan:block -- <plan> --case state/sources/<id>.json [--scenario S<k> --title "<what it proves>" [--take <n>[-<m>]]] [--owner API|UI|E2E] [--why "<≤ 8 words>"] [--role <slug>] [--tag <tag>…] [--rules "<source>"]',
  'npm run plan:block -- <plan> --bug state/sources/<id>.json [--title "<the outcome it expects>"] [--owner API|UI|E2E] [--why "<≤ 8 words>"] [--role <slug>] [--tag <tag>…] [--rules "<source>"]',
  'npm run plan:block -- <plan> --new --title "<feature title>" [--app <app>] [--ticket <id>] [--cases "<TMS> <links>"]',
].join("\n");
const OPTIONS = { "--title": "title", "--tms": "tms", "--owner": "owner", "--why": "why", "--role": "role", "--rules": "rules" };
const ROOT = process.cwd();
export const posix = (file) => file.replace(/\\/g, "/");
const isPrep = (step) => /^(Setup|Cleanup):/.test(step);

/** A `--tag` value added to the call's tags — or a stop naming what a block's Tag takes. */
export function addTag(call, value) {
  const tag = String(value ?? "").trim().toLowerCase();
  if (!/^@[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tag)) stop(`--tag takes one tag, "@" and kebab-case (@smoke, @cross-browser, @responsive) — not "${value}"`);
  if (/^@(api|ui|e2e)$/.test(tag)) stop(`--tag ${tag}: a test has no layer tag — its folder (from --owner) says the layer; a Tag says only when it runs`);
  if (tag !== "@regression" && !(call.tags ??= []).includes(tag)) call.tags.push(tag);
}

/** A plan command's stop: nothing written, the last line says why. */
export const stopper = (name) => (message) => {
  console.log(`${name}: nothing written — ${message}`);
  process.exit(1);
};
const stop = stopper("plan:block");

/**
 * A plan's place: a feature plan specs/<app>/<area>/<feature>/<file>.md or a journey plan
 * specs/e2e/<app>/<area>/<journey>.md → { kind, platform, area, name, file }; undefined otherwise.
 */
export function planPlace(given) {
  const file = posix(path.relative(ROOT, path.resolve(ROOT, given)));
  const parts = file.split("/");
  if (parts[0] !== "specs" || parts.length !== 5 || !file.endsWith(".md")) return undefined;
  if (parts[1] === "e2e") return { kind: "journey", platform: parts[2], area: parts[3], name: parts[4].replace(/\.md$/, ""), file };
  return { kind: "feature", platform: parts[1], area: parts[2], name: parts[3], file };
}

function parse(argv) {
  const [plan, ...rest] = argv;
  if (!plan || plan.startsWith("--")) stop(`name the plan first\n${USAGE}`);
  const call = { plan, steps: [] };
  for (let at = 0; at < rest.length; at += 1) {
    const arg = rest[at];
    if (arg === "--steps") {
      while (at + 1 < rest.length && !rest[at + 1].startsWith("--")) call.steps.push(rest[++at].replace(/\s+/g, " ").trim());
      continue;
    }
    if (arg === "--tag") {
      addTag(call, rest[++at]);
      continue;
    }
    const key = OPTIONS[arg];
    if (!key) stop(`unknown option "${arg}"\n${USAGE}`);
    const value = rest[at + 1];
    if (value === undefined || value.startsWith("--")) stop(`${arg} takes a value\n${USAGE}`);
    call[key] = value.replace(/\s+/g, " ").trim();
    at += 1;
  }
  if (!call.title) stop(`--title is the scenario's outcome in one sentence\n${USAGE}`);
  call.ids = (call.tms ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  return call;
}

/**
 * The block, in the template's order of lines. What a drafted block copies from its source — `tmsWord`,
 * `value`, `basis`, `rules`, `preconditions`, `expects` (one per step), `after` (lines below Cleanup)
 * — replaces the template's words; without them it is the empty block. `tags` join @regression on
 * the Level line; a Rules line only with `rules` — a route naming a rule (`check:`) cites its source there.
 * A drafted block adds two lines of its own: `- Answer steps:` (`answerSteps`, the steps reading the
 * server's answer itself — who proves them is the agent's to say) and, last, `- Drafted from:` (`drafted`,
 * the source file — the gate reads it). `firstStep` numbers a scenario's steps as its case does.
 */
export function blockOf(number, call) {
  const [first] = call.ids;
  const title = first && !call.title.startsWith(`${first} · `) ? `${first} · ${call.title}` : call.title;
  const steps = call.steps.length ? call.steps : [PLACEHOLDER.step];
  // A scenario split out of a case keeps the case's step numbers (docs/Layer Routing Algorithm.md §7).
  const start = call.firstStep ?? 1;
  const routed = steps.map((step, index) => ({ step, n: start + index })).filter(({ step }) => !isPrep(step));
  const routes =
    routed.length > 1 ? routed.map(({ n }, index) => `- Route (step ${n}): ${index === 0 ? PLACEHOLDER.route : PLACEHOLDER.routeOfStep}`) : [`- Route: ${PLACEHOLDER.route}`];
  return [
    `### ${number}. ${title}`,
    `- Level: ${call.owner ?? PLACEHOLDER.owner} — ${call.why ?? PLACEHOLDER.why} · Tag: ${["@regression", ...(call.tags ?? [])].join(" ")} · Role: ${call.role ?? PLACEHOLDER.role} · TMS: ${call.ids.join(", ") || call.tmsWord || PLACEHOLDER.tms}`,
    ...routes,
    `- Value: ${call.value ?? PLACEHOLDER.value}`,
    `- Why: ${call.basis ?? (call.ids.length ? `case ${call.ids.join(", ")}` : PLACEHOLDER.basis)}`,
    "- Status: ready to implement now",
    `- Data: ${PLACEHOLDER.data}`,
    ...(call.rules ? [`- Rules: ${call.rules}`] : []),
    ...(call.answerSteps?.length ? [`- Answer steps: ${call.answerSteps.join(", ")} — ${PLACEHOLDER.answer}`] : []),
    `- Preconditions: ${call.preconditions ?? PLACEHOLDER.preconditions}`,
    "- Steps:",
    ...steps.flatMap((step, index) => [`  ${start + index}. ${step}`, `     - expect: ${call.expects?.[index] || PLACEHOLDER.expect}`]),
    `- Cleanup: ${PLACEHOLDER.cleanup}`,
    ...(call.after ?? []),
    ...(call.drafted ? [`- Drafted from: ${call.drafted}`] : []),
  ].join("\n");
}

/**
 * Appends `call`'s block to the end of its plan's `## Test cases`, numbered after the last, no other
 * line of the plan changed, and prints it — or stops, nothing written. `call` = { plan, title, ids,
 * owner?, why?, role?, steps, …blockOf's }; `held(blocks)` a reason the plan holds this source already
 * (blocks: { n, title, text }), `notes` lines printed under the block.
 */
export function appendBlock(call, { held, notes = [] } = {}) {
  if (call.owner && !["API", "UI", "E2E"].includes(call.owner)) stop(`--owner is API, UI or E2E, not "${call.owner}"`);
  if (call.role && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(call.role)) stop(`--role is a role's slug as the map writes it, not "${call.role}"`);
  const place = planPlace(call.plan);
  const full = path.resolve(ROOT, call.plan);
  if (!fs.existsSync(full)) {
    stop(`no plan at ${posix(call.plan)}: a new plan starts with npm run plan:block -- ${posix(call.plan)} --new --title "<feature title>" (agents/rules/plans.md §Plan body), its cases then added here`);
  }
  if (!place) stop(`${posix(call.plan)} is not a plan — specs/<app>/<area>/<feature>/<feature>.md, or a journey's specs/e2e/<app>/<area>/<journey>.md`);
  if (place.kind === "feature" && call.owner === "E2E") {
    stop(`an E2E scenario has a journey plan of its own — specs/e2e/${place.platform}/${place.area}/<journey>.md (agents/rules/plans.md §E2E journeys); this plan keeps a Not now line "Covered by <its spec>"`);
  }
  if (place.kind === "journey" && call.owner && call.owner !== "E2E") stop(`a journey plan holds E2E scenarios — ${call.owner === "API" ? "an" : "a"} ${call.owner} scenario goes in its feature's plan`);

  const original = fs.readFileSync(full, "utf8");
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const text = original.replace(/\r\n/g, "\n");
  // A plan built from TMS cases (`- Cases:` in its header) takes a case's block only from its saved source.
  const fromCases = /^- Cases:[ \t]*(?!none\b|<)\S/im.test(text.split(/^## Test cases[ \t]*$/m)[0]);
  if (fromCases && call.ids.length && !call.drafted) {
    stop(`${place.file} is built from TMS cases — a case's block comes from its saved source: save it as state/sources/<id>.json, then npm run plan:block -- ${place.file} --case state/sources/<id>.json (it copies the case and marks its answer steps)`);
  }
  const head = /^## Test cases[ \t]*$/m.exec(text);
  if (!head) stop(`${place.file} has no "## Test cases" section — the plan template's sections come first (agents/rules/plans.md §Plan body)`);
  const start = head.index + head[0].length;
  const next = /^## /m.exec(text.slice(start));
  const end = next ? start + next.index : text.length;
  const section = text.slice(start, end);
  const blocks = section.split(/^(?=### \d+\.)/m).flatMap((raw) => {
    const heading = /^### (\d+)\.\s*(.*)$/m.exec(raw);
    return heading?.index === 0 ? [{ n: Number(heading[1]), title: heading[2].trim(), text: raw }] : [];
  });
  const already = held?.(blocks);
  if (already) stop(already);
  const block = blockOf(Math.max(0, ...blocks.map(({ n }) => n)) + 1, call);
  const title = block.split("\n")[0].replace(/^### \d+\.\s*/, "");
  const same = blocks.find((each) => each.title === title);
  if (same) stop(`"${title}" is block #${same.n} already — a case given again is never written again`);

  const body = section.replace(/\s+$/, "");
  const written = `${text.slice(0, start)}${body}\n\n${block}\n${next ? `\n${text.slice(end)}` : ""}`;
  fs.writeFileSync(full, written.replace(/\n/g, eol));
  const number = block.split("\n")[0].replace(/^### (\d+)\..*$/, "$1");
  const wordy = call.why && call.why.split(/\s+/).length > 8 ? [`! --why has ${call.why.split(/\s+/).length} words — the owner's reason is ≤ 8`] : [];
  const below = [...wordy, ...notes].map((line) => `\n${line}`).join("");
  console.log(
    `plan:block — #${number} added to ${place.file} §Test cases:\n\n${block}\n${below}\nFill its <…> and choices from the live check (the plan skill §5); then \`npm run spec:draft -- ${place.file} ${number}\` once the plan is confirmed.`,
  );
}

const NEW_USAGE = 'npm run plan:block -- <plan> --new --title "<feature title>" [--app <app>] [--ticket <id>] [--cases "<TMS> <links>"]';
const NEW_OPTIONS = { "--title": "title", "--app": "app", "--ticket": "ticket", "--cases": "cases" };
// A further account's own line (`login member: …`); `login url:` and the like are settings (as scripts/auth.mjs reads them).
const ROLE_LINE = /^(?:login|password|key) (?!(?:url|body|format|header|prefix)\s*:)([a-z0-9-]+)\s*:/;

/** The map's rows of `app` in "## Apps and services": [{ name, kind, env }]. */
function appRows(map, app) {
  const section = /^## Apps and services[ \t]*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(map)?.[1] ?? "";
  const rows = section.split("\n").filter((line) => line.trim().startsWith("|")).map((line) => line.trim().replace(/^\||\|$/g, "").split("|").map((value) => value.trim()));
  const [header, , ...body] = rows;
  if (!header) return [];
  const column = (word) => header.findIndex((name) => name.toLowerCase().startsWith(word));
  const [platform, name, kind, env] = [column("platform"), column("name"), column("kind"), column("env")];
  return body.filter((row) => row[platform] === app).map((row) => ({ name: row[name], kind: row[kind] ?? "", env: (row[env] ?? "").replace(/`/g, "") }));
}

/** The roles of `app`'s ```auth block, the default one first: { roles, found } — a block without `platform:` serves a map of one app. */
function appRoles(map, app) {
  const blocks = [...map.matchAll(/```auth\n([\s\S]*?)```/g)].map((match) => match[1].split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")));
  const value = (lines, key) => lines.find((line) => line.slice(0, line.indexOf(":")).trim() === key)?.replace(/^[^:]*:/, "").trim();
  const own = blocks.find((lines) => value(lines, "platform") === app) ?? (blocks.length === 1 && !value(blocks[0], "platform") ? blocks[0] : undefined);
  if (!own) return { roles: [], found: false };
  const listed = (value(own, "roles") ?? "").split(",").map((role) => role.trim()).filter(Boolean);
  const signsIn = [value(own, "ui"), value(own, "api"), value(own, "sign-in like")].some((mode) => mode !== undefined && mode !== "none");
  const further = own.map((line) => ROLE_LINE.exec(line)?.[1]).filter(Boolean);
  const roles = [...new Set([...(listed.length ? listed : signsIn ? ["user"] : []), ...further])];
  const fallback = value(own, "default role");
  return { roles: fallback && roles.includes(fallback) ? [fallback, ...roles.filter((role) => role !== fallback)] : roles, found: true };
}

const titled = (slug) => slug.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase());
/** Today as the plans write dates — the local calendar day. */
const today = () => new Date().toLocaleDateString("sv-SE");

/** The map's `- TMS regression mark:` (agents/rules/plans.md §TMS cases); null for none, `none` or the template's <…> — as scripts/gate/plans.mjs regressionMarkOf. */
const markOf = (map) => {
  const mark = /^- TMS regression mark:[ \t]*(\S.*)$/m.exec(map)?.[1]?.trim();
  return !mark || mark.startsWith("<") || /^none\b/i.test(mark) ? null : mark;
};

/**
 * A new plan's text: the template of agents/rules/plans.md §Plan body — its header and empty sections, in its order —
 * with what the map knows filled in. `place` from planPlace; `rows`, `roles` from the map.
 */
export function newPlanText({ place, title, ticket, cases, rows, roles, authFound, mark = null }) {
  const target = (kind, label) => {
    const named = rows.filter((row) => kind.test(row.kind));
    return named.length ? named.map((row) => `- ${label}: ${row.name} / env ${row.env || "<NAME>"}`) : [`- ${label}: none`];
  };
  const role = roles.length ? roles.map((each, index) => (index === 0 && roles.length > 1 ? `${each} (default)` : each)).join(" | ") : "none";
  const journey = place.kind === "journey";
  const heading = journey || title.includes(" — ") ? title : `${titled(place.area)} — ${title}`;
  const hasUi = rows.some((row) => /^UI\b/i.test(row.kind));
  const messages = '- Messages: <action> → success "<exact text>" · error "<exact text>" | none';
  const locks = "- Locks: <lock> — <the shared state> — cases #N | none";
  return [
    `# ${heading}`,
    `- Ticket: ${ticket ?? "<KEY>-<number> | none"}`,
    `- Cases: ${cases ?? "<TMS> <the folder's or the cases' links> | none"}`,
    // The map's TMS regression mark: the set's marked cases, each planned (plans.md §TMS cases, "The regression mark").
    ...(mark && !/^none\b/i.test(cases ?? "") ? [`- Marked: <the set's cases carrying the TMS regression mark ${mark}> | none`] : []),
    "",
    ...(journey
      ? []
      : [
          "## Owners",
          "- this run: auto | api | ui | e2e",
          "- found: UI <n> · API <n> · E2E <n> — <why each API scenario exists (another input of a rule, access, the contract) | an app with an API and API 0: none · other inputs: <why> · access: <why> · contract: <why> | an app without one: none: <why>>",
          "",
          "## Scope",
          "- in: <…> / out: <…>",
          "",
        ]),
    "## Feature Targets (from specs/project-map.md)",
    ...target(/^UI\b/i, "UI app"),
    ...target(/^API\b/i, "API service"),
    "",
    "## Auth (from map)",
    `- auth as: ${authFound && roles.length ? "none | action | precondition" : "none"} · role: ${role}`,
    "",
    "## Test cases",
    "",
    ...(journey || !hasUi
      ? []
      : [
          "## Browsers, phone, screenshots",
          "- browsers: <#N @cross-browser — <the control and why engines differ> | none — <what was checked>>",
          "- phone: <#N @responsive — <what the phone shows> | none — <what was checked at 393 px>>",
          "- screenshots: <#N <the state> — after the tests, Layer: visual | none — <why no stable state matters>>",
          "",
        ]),
    "## Not now",
    "",
    "## Manual case corrections",
    "",
    "## Change log",
    `- ${today()} — new plan — cases affected: none, new plan`,
    "",
    ...(journey
      ? ["## E2E brief", "- connects: <the features and roles the journey crosses — one app>", "- <journey steps, final user-visible check, why API/UI is not enough, setup and cleanup>", messages, locks]
      : [
          "## API brief",
          "- <endpoints the routes name, statuses from the contract; a call only setup, cleanup or a lookup makes marked so right after it (— setup)>",
          "",
          "## UI brief",
          "- <page, actions, step names>",
          messages,
          "- Components: reuse <Name> · new <Name> (reason) | none",
          "- Lands: <switch> on <page> → <page it lands on> | none",
          "- Test ids: all present | missing on <elements> — <the locator kind used instead: role, label, text> (from the screen map)",
          locks,
        ]),
    "",
  ].join("\n");
}

/** `--new`: a new plan's header and empty sections; refuses a plan that exists. */
function newPlan(argv) {
  const [plan, ...rest] = argv;
  if (!plan || plan.startsWith("--")) stop(`name the plan first\n${NEW_USAGE}`);
  const call = {};
  for (let at = 0; at < rest.length; at += 2) {
    const key = NEW_OPTIONS[rest[at]];
    if (!key) stop(`unknown option "${rest[at]}" with --new\n${NEW_USAGE}`);
    const value = rest[at + 1];
    if (value === undefined || value.startsWith("--")) stop(`${rest[at]} takes a value\n${NEW_USAGE}`);
    call[key] = value.replace(/\s+/g, " ").trim();
  }
  if (!call.title) stop(`--title is the feature's title\n${NEW_USAGE}`);
  const place = planPlace(plan);
  if (!place) stop(`${posix(plan)} is not a plan's place — specs/<app>/<area>/<feature>/<feature>.md, or a journey's specs/e2e/<app>/<area>/<journey>.md`);
  if (place.kind === "feature" && path.basename(place.file, ".md") !== place.name) stop(`a new feature plan is named after its folder — specs/${place.platform}/${place.area}/${place.name}/${place.name}.md`);
  const full = path.resolve(ROOT, plan);
  if (fs.existsSync(full)) stop(`${place.file} exists — its blocks are added without --new; a change goes through the plan skill's refresh`);
  const mapFile = path.join(ROOT, "specs", "project-map.md");
  if (!fs.existsSync(mapFile)) stop("no specs/project-map.md — the map is filled first (the setup skill)");
  const original = fs.readFileSync(mapFile, "utf8");
  const map = original.replace(/\r\n/g, "\n");
  const app = call.app ?? place.platform;
  const rows = appRows(map, app);
  if (!rows.length) stop(`no "${app}" row in specs/project-map.md "## Apps and services" — a plan names only an app of the map (add its rows first, or --app <its platform>)`);
  const { roles, found } = appRoles(map, app);
  const text = newPlanText({ place, title: call.title, ticket: call.ticket, cases: call.cases, rows, roles, authFound: found, mark: markOf(map) });
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, original.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text);
  const other = rows.filter((row) => !/^(UI|API)\b/i.test(row.kind));
  const notes = [
    ...(other.length ? [`Not in Feature Targets (neither UI nor API): ${other.map((row) => `${row.name} (${row.kind})`).join(", ")}`] : []),
    ...(found ? [] : [`! no \`\`\`auth block for ${app} in specs/project-map.md §Auth — the setup skill sets sign-in up first when the feature needs a signed-in user`]),
  ];
  console.log(
    `plan:block --new — ${place.file} written:\n\n${text}${notes.length ? `\n${notes.join("\n")}\n` : ""}\nFill its <…> and choices (the plan skill §5), then add its blocks: npm run plan:block -- ${place.file} --title "<title>" … or --case state/sources/<id>.json`,
  );
}

async function main(argv) {
  if (argv.includes("--new")) return newPlan(argv.filter((arg) => arg !== "--new"));
  // A block drafted from a saved source: plan-draft.mjs builds on this file's exports, so it is
  // loaded here, once this module has finished loading — a static import (or awaiting main at the top
  // level, which keeps this module loading) would be a cycle.
  if (argv.includes("--case") || argv.includes("--bug")) {
    const { main: draft } = await import("./plan-draft.mjs");
    return draft(argv);
  }
  appendBlock(parse(argv));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.log(`plan:block: nothing written — ${error?.stack ?? error}`);
    process.exit(1);
  });
}
