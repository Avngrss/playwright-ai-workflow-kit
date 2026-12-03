/**
 * The Python pack's bodies of three core scripts (scripts/pack/contracts.md §Hooks) — core reads the plan and the map
 * and says what to make; this file writes it as Python, in the kit's grammar of a test (src/fixtures/test.py):
 *   draftSpec   npm run spec:draft — a test's skeleton in its owner's *_test.py (scripts/agent/spec-draft.mjs)
 *   addApp      npm run app:add — an app's own fixtures under src/fixtures/<app_snake>/ and the conftest of each of its
 *               test folders (scripts/agent/add-app.mjs)
 *   apiTypes    npm run api:types — an app's answer models (pydantic) from its contract (scripts/agent/api-types.mjs)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { snakeOf } from "./files.mjs";
import { venvPython } from "./run.mjs";

const ROOT = process.cwd();
const isPrep = (title) => /^(Setup|Cleanup):/.test(title);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// A JSON string is a Python string too: double quotes, \" and \\ escapes, \uXXXX for control characters.
const quote = (text) => JSON.stringify(text);
const mapText = () => {
  const file = path.join(ROOT, "specs", "project-map.md");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
};
let notes = [];

// ── spec:draft ─────────────────────────────────────────────────────────────────────────────────────
/** What case_links() takes: the cases' folder when the app's case link has {folder} — from the specs beside, else the plan's folder link. */
function folderArg(app, plan, specDirs) {
  const links = Object.fromEntries([...mapText().matchAll(/^- case link(?: ([a-z0-9-]+))?:[ \t]*(\S+)/gm)].map(([, owner, link]) => [owner ?? "", link]));
  const link = links[app] ?? links[""];
  if (!link) {
    notes.push(`specs/project-map.md §Test cases (TMS) has no "case link ${app}:" line — the report links no case until it has (the plan skill adds it from the first case link pasted)`);
    return "";
  }
  if (!link.includes("{folder}")) return "";
  for (const dir of specDirs.filter((each) => fs.existsSync(each))) {
    for (const file of fs.readdirSync(dir).filter((name) => name.endsWith("_test.py"))) {
      const given = /\bcase_links\(([^)]+)\)/.exec(fs.readFileSync(path.join(dir, file), "utf8"))?.[1];
      if (given) return given.trim();
    }
  }
  const prefix = link.slice(0, link.indexOf("{folder}")).replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
  const named = new RegExp(`${prefix}([^/?#\\s)\`]+)`).exec(plan)?.[1];
  if (named) return /^\d+$/.test(named) ? named : quote(named);
  notes.push(`${app}'s case link has {folder} and neither the plan nor the specs beside it name the cases' folder — fill case_links("<folder>")`);
  return quote("<folder>");
}

// ── The test ───────────────────────────────────────────────────────────────────────────────────────
/** A plan step as a step title: the case's words, its looking verb ("review", "look at", "check", "compare") reading "verify". */
function stepTitle(text) {
  let title = capital(text.replace(/`([^`]*)`/g, "$1").replace(/\s+/g, " ").trim().replace(/[.;,]\s*$/, ""));
  if (isPrep(title)) return title;
  title = title.replace(/^(?:Review|Look at|Check|Compare)\s+/, "Verify ");
  const joins = [...title.matchAll(/(?:;|,\s*then)\s+(?:review|look at|check|compare)\s+/gi)];
  const last = joins.at(-1);
  if (last) title = `${title.slice(0, last.index)} and verify ${title.slice(last.index + last[0].length)}`;
  return title;
}

const comment = (label, text) => `# ${label}: ${text.replace(/\s+/g, " ").trim()}`;

/** A test function's name from its title: the case id and scenario dropped, snake_case, at most about 60 characters. */
function functionName(title, taken) {
  const words = title
    .replace(/^[A-Z][A-Z0-9]*-?\d+\s*·\s*/, "")
    .replace(/^S\d+\s*·\s*/, "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  let name = "test";
  for (const word of words) {
    if (name.length + word.length + 1 > 60 && name !== "test") break;
    name += `_${word}`;
  }
  let unique = name;
  for (let n = 2; taken.has(unique); n += 1) unique = `${name}_${n}`;
  return unique;
}

/** The test, as its lines from column 0 — a method (`self`) inside a describe class, else a module function. */
function testLines(draft, { method, taken }) {
  const steps = draft.steps.map((step) => ({ ...step, title: stepTitle(step.text), lines: [] }));
  const acting = steps.filter(({ title }) => !isPrep(title));
  // Each step with a route of its own (`Route (step n):`) checks its own answer — each says what it verifies;
  // a scenario of one route verifies once, in its last step.
  const routedSteps = new Set(draft.routes.map(({ step }) => step).filter((step) => step !== null));
  const checking = routedSteps.size ? acting.filter(({ n }) => routedSteps.has(n)) : acting.some(({ title }) => /\bverify\b/i.test(title)) ? [] : acting.slice(-1);
  for (const step of checking.filter(({ title }) => !/\bverify\b/i.test(title))) {
    step.title += " and verify <…>";
    notes.push(`step ${step.n} reads "… and verify <…>" — name what it verifies (the implement skill, Naming)`);
  }
  const top = [];
  for (const { step, line } of draft.routes) {
    const into = step === null ? acting[0] : steps.find(({ n }) => n === step);
    (into ? into.lines : top).push(comment(into || step === null ? "Route" : `Route (step ${step}, which the plan lacks)`, line));
  }
  for (const step of steps) if (step.expect) step.lines.push(comment("expect", step.expect));
  // The case link only: the report takes the severity from the plan (src/reporting/report_tree.py).
  const annotation = draft.ids.map((id) => `tms(${id})`);
  const annotated = annotation.length === 0 ? "" : `, annotation=${annotation.length > 1 ? `[${annotation.join(", ")}]` : annotation[0]}`;
  const head = [...(/^none\b/i.test(draft.data) ? [] : [comment("Data", draft.data)]), ...(/^none\b/i.test(draft.cleanup) ? [] : [comment("Cleanup", draft.cleanup)]), ...top];
  return [
    `@test(${quote(draft.title)}, tag=[${draft.tags.map(quote).join(", ")}]${annotated})`,
    `def ${functionName(draft.title, taken)}(${method ? "self" : ""}):`,
    ...head.map((line) => `    ${line}`),
    ...steps.flatMap(({ title, lines }) => [`    with step(${quote(title)}):`, ...lines.map((line) => `        ${line}`), "        pass"]),
  ];
}

const pascal = (text) =>
  text
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((word) => capital(word.toLowerCase()))
    .join("");
const indented = (lines, by) => lines.map((line) => (line ? `${" ".repeat(by)}${line}` : line)).join("\n");

/** A role's tests sit in a describe class of their own, so the tests after them keep the default role. */
const roleDescribe = (role, test) => {
  const title = role === "none" ? "Signed out" : `As ${role}`;
  return [`@describe(${quote(title)})`, `@use(role=${quote(role)})`, `class Test${pascal(title) || "Role"}:`, ...test.map((line) => (line ? `    ${line}` : line))];
};

// ── The spec ───────────────────────────────────────────────────────────────────────────────────────
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;

/**
 * Each class of the spec with its decorators: its first decorator's line, the class line, its indentation and the
 * last line of its body (0-based) — a body ends before the next non-blank line indented no deeper than the class.
 */
function classesOf(lines) {
  const found = [];
  lines.forEach((line, index) => {
    if (!/^\s*class\s+\w+/.test(line)) return;
    const indent = indentOf(line);
    let first = index;
    while (first > 0 && /^\s*@/.test(lines[first - 1]) && indentOf(lines[first - 1]) === indent) first -= 1;
    let end = index;
    for (let at = index + 1; at < lines.length; at += 1) {
      if (!lines[at].trim()) continue;
      if (indentOf(lines[at]) <= indent) break;
      end = at;
    }
    found.push({ first, line: index, indent, end, decorators: lines.slice(first, index) });
  });
  return found;
}

/** The import names a `from src.fixtures.<app>.test import …` statement gives, and where it sits (0-based, inclusive). */
function fixturesImport(lines, snake) {
  const start = lines.findIndex((line) => new RegExp(`^from\\s+src\\.fixtures\\.${snake}\\.test\\s+import\\b`).test(line));
  if (start === -1) return undefined;
  let end = start;
  if (/\(\s*(#.*)?$/.test(lines[start])) while (end < lines.length - 1 && !lines[end].includes(")")) end += 1;
  const names = lines
    .slice(start, end + 1)
    .join(" ")
    .replace(/^.*?\bimport\b/, "")
    .replace(/#[^\n]*/g, "")
    .replace(/[()]/g, "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return { start, end, names };
}

/** The line after the module's imports (0-based): after its docstring, comments and import statements. */
function afterImports(lines) {
  let at = 0;
  let end = 0;
  const docstring = /^\s*(?:[rRbBuU]{0,2})("""|''')/.exec(lines[0] ?? "");
  if (docstring) {
    const closes = (line, from) => line.indexOf(docstring[1], from) !== -1;
    if (!closes(lines[0], lines[0].indexOf(docstring[1]) + 3)) while (at < lines.length - 1 && !closes(lines[++at], 0));
    at += 1;
    end = at;
  }
  for (; at < lines.length; at += 1) {
    const line = lines[at];
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^(?:import|from)\s/.test(line)) break;
    if (/\(\s*(#.*)?$/.test(line)) while (at < lines.length - 1 && !lines[at].includes(")")) at += 1;
    end = at + 1;
  }
  return end;
}

const importLine = (snake, names) => {
  const line = `from src.fixtures.${snake}.test import ${names.join(", ")}`;
  return line.length <= 120 ? [line] : [`from src.fixtures.${snake}.test import (`, ...names.map((name) => `    ${name},`), ")"];
};

/** The spec's import of its app's grammar holding `needed`, and `tms = case_links(…)` when the test links cases. */
function withImports(source, snake, needed, draft, tmsLine) {
  let lines = source.split("\n");
  const found = fixturesImport(lines, snake);
  if (found) {
    const names = [...new Set([...found.names, ...needed])].sort();
    if (names.length !== found.names.length) lines.splice(found.start, found.end - found.start + 1, ...importLine(snake, names));
  } else {
    const at = afterImports(lines);
    lines.splice(at, 0, ...importLine(snake, [...needed].sort()), ...(at === 0 && lines.length && lines[0].trim() ? [""] : []));
  }
  if (draft.ids.length && !lines.some((line) => /^tms\s*=\s*case_links\(/.test(line))) {
    const at = afterImports(lines);
    lines.splice(at, 0, "", tmsLine());
  }
  return lines.join("\n");
}

/** The test put into the spec's text: in the describe class of its role, else at the end of the top describe class (or the file). */
function appended(source, draft, defaultRole, taken) {
  const lines = source.replace(/\s+$/, "").split("\n");
  const classes = classesOf(lines);
  const insert = (after, block) => [...lines.slice(0, after + 1), "", block, ...lines.slice(after + 1)].join("\n").replace(/\s*$/, "\n");
  if (draft.role !== defaultRole) {
    const home = classes.find(({ decorators }) => decorators.some((line) => new RegExp(`^\\s*@use\\([^)]*\\brole\\s*=\\s*["']${draft.role}["']`).test(line)));
    if (home) return { text: insert(home.end, indented(testLines(draft, { method: true, taken }), home.indent + 4)), where: "appended in its role's @describe class" };
  }
  const top = classes.find(({ indent, decorators }) => indent === 0 && decorators.some((line) => /^@describe\(/.test(line)));
  if (top) {
    const test = testLines(draft, { method: true, taken });
    const block = draft.role === defaultRole ? test : roleDescribe(draft.role, test);
    return { text: insert(top.end, indented(block, 4)), where: "appended in its @describe class" };
  }
  if (draft.role === defaultRole) return { text: `${lines.join("\n")}\n\n\n${indented(testLines(draft, { method: false, taken }), 0)}\n`, where: "appended at its end" };
  return { text: `${lines.join("\n")}\n\n\n${indented(roleDescribe(draft.role, testLines(draft, { method: true, taken })), 0)}\n`, where: "appended at its end" };
}

/** How a route's answer is read in the test (docs/Layer Routing Algorithm.md §7) — one line per kind the block's routes use. */
function routeNotes(routes) {
  const kinds = new Set(routes.map(({ line }) => /^(api|intercept|no-request|screen-only)\b/.exec(line)?.[1]).filter(Boolean));
  return [
    ...(kinds.has("intercept") ? ["an intercept route: the action's answer through answer_to / answers_to (src/fixtures/pages.py) — never a second read of it"] : []),
    ...(kinds.has("api") ? ["an api route: the call through the app's bound client, its answer read with answer_of and checked in the step: assert answer.status == 201, answer.says (src/assertions/shared/http.py)"] : []),
    ...(kinds.has("no-request") || kinds.has("screen-only") ? ["a no-request / screen-only route listens to nothing — the screen's checks only"] : []),
  ];
}

/**
 * The skeleton of a drafted block (core's `draft`: title, owner, layer, role, ids, tags, data, cleanup, steps, routes)
 * in its owner's spec — appended in its @describe class (a role's tests in that role's class), or the file created
 * with the imports it uses. { stop } when it cannot be written; else { spec, text, where, test, notes, routeNotes }
 * — core writes `text` to `spec` and prints the rest.
 */
export function draftSpec({ draft, place, plan, app, defaultRole }) {
  notes = [];
  const snake = snakeOf(app);
  if (!fs.existsSync(path.join(ROOT, "src", "fixtures", snake, "test.py"))) return { stop: `${app} has no fixtures of its own yet — npm run app:add -- ${app}, then draft again` };
  const file = snakeOf(place.name);
  const spec = place.kind === "journey" ? `tests/e2e/${app}/${place.area}/${file}_e2e_test.py` : `tests/${draft.layer}/${app}/${place.area}/${place.name}/${file}_${draft.layer}_test.py`;
  const full = path.join(ROOT, spec);
  const specDirs = [...new Set(["api", "ui", "e2e"].map((layer) => path.dirname(path.join(ROOT, spec.replace(/^tests\/(api|ui|e2e)\//, `tests/${layer}/`)))))];
  const tmsLine = () => `tms = case_links(${folderArg(app, plan, specDirs)})`;
  const needed = new Set(["step", "test", ...(draft.ids.length ? ["case_links"] : []), ...(draft.role !== defaultRole ? ["describe", "use"] : [])]);
  let text;
  let where;
  let shown;
  if (fs.existsSync(full)) {
    const original = fs.readFileSync(full, "utf8");
    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    const source = original.replace(/\r\n/g, "\n");
    const taken = new Set([...source.matchAll(/^\s*def\s+(test\w*)\s*\(/gm)].map(([, name]) => name));
    // The top describe class takes the test; without one the file's own functions are module-level tests.
    const inClass = classesOf(source.split("\n")).some(({ indent, decorators }) => indent === 0 && decorators.some((line) => /^@describe\(/.test(line)));
    ({ text, where } = appended(withImports(source, snake, needed, draft, tmsLine), draft, defaultRole, new Set(taken)));
    shown = testLines(draft, { method: inClass || draft.role !== defaultRole, taken });
    notes = [...new Set(notes)];
    text = text.replace(/\n/g, eol);
  } else {
    const heading = /^# (.+)$/m.exec(plan)?.[1]?.trim() ?? place.name;
    needed.add("describe");
    const test = testLines(draft, { method: true, taken: new Set() });
    const body = draft.role === defaultRole ? test : roleDescribe(draft.role, test);
    text = [
      ...importLine(snake, [...needed].sort()),
      "",
      ...(draft.ids.length ? [tmsLine(), ""] : []),
      "",
      `@describe(${quote(heading)})`,
      `class Test${pascal(heading) || "Feature"}:`,
      indented(body, 4),
      "",
    ].join("\n");
    where = "a new spec";
    shown = test;
    notes = [...new Set(notes)];
  }
  return { spec, text, where, test: indented(shown, 0), notes, routeNotes: routeNotes(draft.routes) };
}

// ── app:add ────────────────────────────────────────────────────────────────────────────────────────
const GRAMMAR = ["case_links", "case_url", "describe", "describe_tags", "expect", "expect_screenshot", "poll", "skip_if", "step", "test", "tms", "use"];

/**
 * An app's own fixtures: src/fixtures/<app_snake>/data.py (its data and bound clients), pages.py (its Page Objects)
 * and test.py — the grammar its specs import — plus tests/<api|ui|e2e>/<app>/conftest.py, through which only that
 * app's tests see its fixtures (pytest registers a fixture where a conftest or a plugin names it). They sit on top of
 * the shared chain (the root conftest.py), so another app's tests never see them. A file that exists is kept. The
 * lines to print.
 */
export function addApp(app) {
  const snake = snakeOf(app);
  const files = {
    [`src/fixtures/${snake}/__init__.py`]: "",
    [`src/fixtures/${snake}/data.py`]: `"""${app}'s test data — bound clients of the signed-in role and disposable data (created before the test, removed
after) that its specs need without testing them. Only ${app}'s tests see these (tests/<layer>/${app}/conftest.py); the
shared chain under src/fixtures/ is the template's and never edited.

    @pytest.fixture
    def orders(api_request_context: APIRequestContext, auth_headers: dict[str, str]) -> OrdersClient:
        return OrdersClient(api_request_context, auth_headers)
"""
`,
    [`src/fixtures/${snake}/pages.py`]: `"""${app}'s Page Objects — one fixture per page its tests open, built on \`page\`.

    @pytest.fixture
    def cart_page(page: Page) -> CartPage:
        return CartPage(page)
"""
`,
    [`src/fixtures/${snake}/test.py`]: `"""What ${app}'s specs import: the kit's grammar of a test (src/fixtures/test.py) and the links to ${app}'s cases —
\`tms = case_links(<folder>)\` once in a spec, then \`annotation=tms(101)\`; the URL comes from the map."""

from src.fixtures.test import ${GRAMMAR.join(", ")}

__all__ = [${GRAMMAR.map(quote).join(", ")}]
`,
    ...Object.fromEntries(
      ["api", "ui", "e2e"].map((layer) => [
        `tests/${layer}/${app}/conftest.py`,
        `"""${app}'s fixtures, for ${app}'s ${layer === "e2e" ? "E2E" : layer.toUpperCase()} tests only."""

from src.fixtures.${snake}.data import *  # noqa: F403
from src.fixtures.${snake}.pages import *  # noqa: F403
`,
      ]),
    ),
  };
  const lines = [];
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(ROOT, file);
    if (fs.existsSync(full)) {
      lines.push(`= ${file} (kept)`);
      continue;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    lines.push(`+ ${file}`);
  }
  lines.push(`${app}'s specs: from src.fixtures.${snake}.test import describe, expect, step, test`);
  return lines;
}

// ── api:types ──────────────────────────────────────────────────────────────────────────────────────
// The methods an OpenAPI 3 path item has; its other fields are not operations.
const READ_METHODS = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);
const PATH_FIELDS = new Set(["summary", "description", "servers", "parameters", "$ref", "additionalOperations"]);
const GENERATOR = "datamodel-code-generator";

/**
 * The operations the generated models leave out without a word: methods the generator does not read — OpenAPI 3.2's
 * `query`, a path item's `additionalOperations` — each { method, route }.
 */
function leftOut(contract) {
  const left = [];
  for (const [route, item] of Object.entries(contract.paths ?? {})) {
    if (!item || typeof item !== "object") continue;
    for (const [key, value] of Object.entries(item)) {
      if (!READ_METHODS.has(key) && !PATH_FIELDS.has(key) && value && typeof value === "object") left.push({ method: key, route });
    }
    for (const method of Object.keys(item.additionalOperations ?? {})) left.push({ method, route });
  }
  return left;
}

/** The generator's own command line: pydantic v2 models of the contract's schemas and of the answers its paths spell inline. */
function generate(contract, header) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-api-types-"));
  try {
    const input = path.join(dir, "contract.json");
    const output = path.join(dir, "contract.py");
    fs.writeFileSync(input, JSON.stringify(contract));
    const args = [
      "-m",
      "datamodel_code_generator",
      "--input",
      input,
      "--input-file-type",
      "openapi",
      "--openapi-scopes",
      "schemas",
      "paths",
      "--output",
      output,
      "--output-model-type",
      "pydantic_v2.BaseModel",
      "--target-python-version",
      "3.11",
      "--use-standard-collections",
      "--use-union-operator",
      "--use-schema-description",
      "--disable-timestamp",
      "--custom-file-header",
      header,
    ];
    const done = spawnSync(venvPython(), args, { cwd: ROOT, encoding: "utf8", windowsHide: true, timeout: 120_000 });
    if (done.status !== 0 || !fs.existsSync(output)) {
      const said = `${done.stderr ?? ""}${done.stdout ?? ""}`.trim().split("\n").filter(Boolean).at(-1) ?? done.error?.message ?? `exit ${done.status}`;
      throw new Error(`${GENERATOR} could not model it: ${said}`);
    }
    return fs.readFileSync(output, "utf8").replace(/\r\n/g, "\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The app's answer models from its contract (OpenAPI 3, read by core) in src/api/clients/<app_snake>/contract.py —
 * pydantic v2 models the app's clients read their answers with (`json(…, Model)`, `answer_path(…, Model)`,
 * agents/rules/api.md §Response schemas). `fileOf(app)` names the file; `prepare()` an error line when the generator
 * is missing from the .venv; `write()` the lines to print (throws when the models cannot be written; the file then stays).
 */
export const apiTypes = {
  fileOf: (app) => `src/api/clients/${snakeOf(app)}/contract.py`,
  async prepare() {
    const python = venvPython();
    const found = python && spawnSync(python, ["-c", "import datamodel_code_generator"], { cwd: ROOT, stdio: "ignore", windowsHide: true }).status === 0;
    return found ? undefined : `${GENERATOR} is not installed in .venv — run npm install (pyproject.toml lists it).`;
  },
  async write({ app, address, contract }) {
    const file = apiTypes.fileOf(app);
    const full = path.join(ROOT, file);
    const before = fs.existsSync(full) ? fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n") : "";
    const models = generate(contract, `# Written by npm run api:types from ${address} — never edited by hand: run it again when the API changes.`);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, models);
    const schemas = Object.keys(contract.components?.schemas ?? {}).length;
    const what = before === models ? "unchanged" : before ? "updated — npm run typecheck names every place to update" : "written";
    const lines = [`${app}: ${file} ${what} (${schemas} answer types).`];
    const left = leftOut(contract);
    if (left.length) {
      const methods = [...new Set(left.map(({ method }) => method.toLowerCase()))].join(", ");
      const where = left.map(({ method, route }) => `${method.toUpperCase()} ${route}`);
      lines.push(`! ${app}: ${left.length} operations left out — methods ${GENERATOR} does not read: ${methods} (${where.slice(0, 5).join(", ")}${where.length > 5 ? `, … ${where.length - 5} more` : ""}) — a client for one keeps hand-written models`);
    }
    return lines;
  },
};
