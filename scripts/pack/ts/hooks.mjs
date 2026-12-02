/**
 * The TypeScript pack's bodies of three core scripts (scripts/pack/contracts.md §Hooks) — core reads the plan and the
 * map and says what to make; this file writes it as TypeScript:
 *   draftSpec   npm run spec:draft — a test's skeleton in its owner's *.spec.ts (scripts/agent/spec-draft.mjs)
 *   addApp      npm run app:add — an app's own fixtures under src/fixtures/<app>/ (scripts/agent/add-app.mjs)
 *   apiTypes    npm run api:types — an app's answer types from its contract (scripts/agent/api-types.mjs)
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const isPrep = (title) => /^(Setup|Cleanup):/.test(title);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const quote = (text) => JSON.stringify(text);
const mapText = () => {
  const file = path.join(ROOT, "specs", "project-map.md");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
};
let notes = [];

// ── spec:draft ─────────────────────────────────────────────────────────────────────────────────────
/** What caseLinks() takes: the cases' folder when the app's case link has {folder} — from the specs beside, else the plan's folder link. */
function folderArg(app, plan, specDirs) {
  const links = Object.fromEntries([...mapText().matchAll(/^- case link(?: ([a-z0-9-]+))?:[ \t]*(\S+)/gm)].map(([, owner, link]) => [owner ?? "", link]));
  const link = links[app] ?? links[""];
  if (!link) {
    notes.push(`specs/project-map.md §Test cases (TMS) has no "case link ${app}:" line — caseLinks() throws until it has (the plan skill adds it from the first case link pasted)`);
    return "";
  }
  if (!link.includes("{folder}")) return "";
  for (const dir of specDirs.filter((each) => fs.existsSync(each))) {
    for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".spec.ts"))) {
      const given = /\bcaseLinks\(([^)]+)\)/.exec(fs.readFileSync(path.join(dir, file), "utf8"))?.[1];
      if (given) return given.trim();
    }
  }
  const prefix = link.slice(0, link.indexOf("{folder}")).replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
  const named = new RegExp(`${prefix}([^/?#\\s)\`]+)`).exec(plan)?.[1];
  if (named) return /^\d+$/.test(named) ? named : quote(named);
  notes.push(`${app}'s case link has {folder} and neither the plan nor the specs beside it name the cases' folder — fill caseLinks("<folder>")`);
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

const comment = (label, text) => `// ${label}: ${text.replace(/\s+/g, " ").trim()}`;

/** The test, as its lines from column 0. */
function testLines(draft) {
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
  // The case link only: the report takes the severity from the plan (src/reporting/report-tree.ts).
  const annotation = draft.ids.map((id) => `tms(${id})`);
  const annotated = annotation.length === 0 ? "" : `, annotation: ${annotation.length > 1 ? `[${annotation.join(", ")}]` : annotation[0]}`;
  const options = `{ tag: [${draft.tags.map(quote).join(", ")}]${annotated} }`;
  const head = [...(/^none\b/i.test(draft.data) ? [] : [comment("Data", draft.data)]), ...(/^none\b/i.test(draft.cleanup) ? [] : [comment("Cleanup", draft.cleanup)]), ...top];
  return [
    "test(",
    `  ${quote(draft.title)},`,
    `  ${options},`,
    "  async () => {",
    ...head.map((line) => `    ${line}`),
    ...steps.flatMap(({ title, lines }) => [`    await test.step(${quote(title)}, async () => {`, ...lines.map((line) => `      ${line}`), "    });"]),
    "  },",
    ");",
  ];
}

/** A role's tests sit in a describe of their own, so the tests after them keep the default role. */
const roleDescribe = (role, test) => [`test.describe(${quote(role === "none" ? "Signed out" : `As ${role}`)}, () => {`, `  test.use({ role: ${quote(role)} });`, "", ...test.map((line) => (line ? `  ${line}` : line)), "});"];
const indented = (lines, by) => lines.map((line) => (line ? `${" ".repeat(by)}${line}` : line)).join("\n");

// ── The spec ───────────────────────────────────────────────────────────────────────────────────────
/** The offset where the bracket opened at `from` closes — strings, comments and template literals skipped. */
function closeOf(source, from) {
  const templates = [];
  let depth = 0;
  let mode = null;
  for (let at = from; at < source.length; at += 1) {
    const [char, next] = [source[at], source[at + 1]];
    if (mode === "//") {
      if (char === "\n") mode = null;
    } else if (mode === "/*") {
      if (char === "*" && next === "/") [mode, at] = [null, at + 1];
    } else if (mode === "'" || mode === '"') {
      if (char === "\\") at += 1;
      else if (char === mode || char === "\n") mode = null;
    } else if (mode === "`") {
      if (char === "\\") at += 1;
      else if (char === "`") mode = null;
      else if (char === "$" && next === "{") {
        templates.push(depth);
        [depth, mode, at] = [depth + 1, null, at + 1];
      }
    } else if (char === "/" && (next === "/" || next === "*")) [mode, at] = [`/${next}`, at + 1];
    else if (char === "'" || char === '"' || char === "`") mode = char;
    else if ("([{".includes(char)) depth += 1;
    else if (")]}".includes(char)) {
      depth -= 1;
      if (templates.length && depth === templates.at(-1)) {
        templates.pop();
        mode = "`";
      } else if (depth === 0) return at;
    }
  }
  return -1;
}

const lineStartAt = (source, offset) => source.lastIndexOf("\n", offset - 1) + 1;
const indentAt = (source, offset) => /^[ \t]*/.exec(source.slice(lineStartAt(source, offset)))[0].length;

/** Each test.describe of the spec: where it starts, its indentation, and where its body's closing line starts. */
function describesOf(source) {
  return [...source.matchAll(/\btest\.describe\(/g)].flatMap((match) => {
    const close = closeOf(source, match.index + "test.describe".length);
    const brace = source.slice(0, close).search(/\}\s*,?\s*$/);
    return close === -1 || brace === -1 ? [] : [{ start: match.index, close, indent: indentAt(source, match.index), bodyEnd: lineStartAt(source, brace) }];
  });
}

/** The end of the import statements (offset), 0 when there are none. */
const importsEnd = (source) => [...source.matchAll(/^import\b(?:[\s\S]*?\bfrom\s*)?["'][^"'\n]+["'];?[ \t]*$/gm)].reduce((end, match) => match.index + match[0].length, 0);

function withImports(source, draft, app, tmsLine) {
  let text = source;
  const fixtures = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*["']src/fixtures/${app}/test["'];?`);
  if (draft.ids.length && !/\bconst\s+tms\s*=\s*caseLinks\(/.test(text)) {
    const found = fixtures.exec(text);
    if (found) {
      const names = [...new Set([...found[1].split(",").map((name) => name.trim()).filter(Boolean), "caseLinks"])].sort();
      text = text.replace(found[0], `import { ${names.join(", ")} } from "src/fixtures/${app}/test";`);
    } else text = `import { caseLinks } from "src/fixtures/${app}/test";\n${text}`;
  }
  if (draft.ids.length && !/\bconst\s+tms\s*=\s*caseLinks\(/.test(text)) {
    const end = importsEnd(text);
    text = `${text.slice(0, end)}\n\n${tmsLine()}${text.slice(end)}`;
  }
  return text;
}

/** The test put into the spec's text: in the describe of its role, else at the end of the top describe (or the file). */
function appended(source, draft, test, defaultRole) {
  const describes = describesOf(source);
  const inner = (offset) => describes.filter(({ start, close }) => start < offset && offset < close).sort((a, b) => b.start - a.start)[0];
  const insert = (offset, text) => `${source.slice(0, offset)}\n${text}\n${source.slice(offset)}`;
  if (draft.role !== defaultRole) {
    const use = new RegExp(`test\\.use\\(\\s*\\{[^}]*\\brole\\s*:\\s*["'\`]${draft.role}["'\`]`).exec(source);
    const home = use && inner(use.index);
    if (home) return { text: insert(home.bodyEnd, indented(test, indentAt(source, use.index))), where: `appended in its role's test.describe` };
  }
  const lines = draft.role === defaultRole ? test : roleDescribe(draft.role, test);
  const top = describes.find(({ indent }) => indent === 0);
  if (top) return { text: insert(top.bodyEnd, indented(lines, 2)), where: "appended in its test.describe" };
  return { text: `${source.replace(/\s+$/, "")}\n\n${indented(lines, 0)}\n`, where: "appended at its end" };
}

/** How a route's answer is read in the test (docs/Layer Routing Algorithm.md §7) — one line per kind the block's routes use. */
function routeNotes(routes) {
  const kinds = new Set(routes.map(({ line }) => /^(api|intercept|no-request|screen-only)\b/.exec(line)?.[1]).filter(Boolean));
  return [
    ...(kinds.has("intercept") ? ["an intercept route: the action's answer through answerTo / answersTo (src/fixtures/pages.fixture.ts) — never a second read of it"] : []),
    ...(kinds.has("api") ? ["an api route: the call through the app's bound client, its answer read with answerOf and checked in the step: expect(answer.status, answer.says) (src/assertions/shared/http.ts)"] : []),
    ...(kinds.has("no-request") || kinds.has("screen-only") ? ["a no-request / screen-only route listens to nothing — the screen's checks only"] : []),
  ];
}


/**
 * The skeleton of a drafted block (core's `draft`: title, owner, layer, role, ids, tags, data, cleanup, steps, routes)
 * in its owner's spec — appended in its test.describe (a role's tests in that role's describe), or the file created
 * with the imports it uses. { stop } when it cannot be written; else { spec, text, where, test, notes, routeNotes }
 * — core writes `text` to `spec` and prints the rest.
 */
export function draftSpec({ draft, place, plan, app, defaultRole }) {
  notes = [];
  if (!fs.existsSync(path.join(ROOT, "src", "fixtures", app, "test.ts"))) return { stop: `${app} has no fixtures of its own yet — npm run app:add -- ${app}, then draft again` };
  const spec =
    place.kind === "journey" ? `tests/e2e/${app}/${place.area}/${place.name}.e2e.spec.ts` : `tests/${draft.layer}/${app}/${place.area}/${place.name}/${place.name}.${draft.layer}.spec.ts`;
  const full = path.join(ROOT, spec);
  const specDirs = [...new Set(["api", "ui", "e2e"].map((layer) => path.dirname(path.join(ROOT, spec.replace(/^tests\/(api|ui|e2e)\//, `tests/${layer}/`)))))];
  const tmsLine = () => `const tms = caseLinks(${folderArg(app, plan, specDirs)});`;
  const test = testLines(draft);
  let text;
  let where;
  if (fs.existsSync(full)) {
    const original = fs.readFileSync(full, "utf8");
    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    ({ text, where } = appended(withImports(original.replace(/\r\n/g, "\n"), draft, app, tmsLine), draft, test, defaultRole));
    text = text.replace(/\n/g, eol);
  } else {
    const heading = /^# (.+)$/m.exec(plan)?.[1]?.trim() ?? place.name;
    const imports = [`import { ${draft.ids.length ? "caseLinks, " : ""}test } from "src/fixtures/${app}/test";`];
    const body = draft.role === defaultRole ? test : roleDescribe(draft.role, test);
    text = [...imports, "", ...(draft.ids.length ? [tmsLine(), ""] : []), `test.describe(${quote(heading)}, () => {`, indented(body, 2), "});", ""].join("\n");
    where = "a new spec";
  }
  return { spec, text, where, test: indented(test, 0), notes, routeNotes: routeNotes(draft.routes) };
}

// ── app:add ────────────────────────────────────────────────────────────────────────────────────────
/**
 * An app's own fixtures: src/fixtures/<app>/data.fixture.ts (its data and bound clients), pages.fixture.ts (its Page
 * Objects) and test.ts — the `test` its specs import. They sit on top of the shared chain (src/fixtures/test.ts), so
 * another app's tests never see them. A file that exists is kept. The lines to print.
 */
export function addApp(app) {
  const files = {
    "data.fixture.ts": `import { expect, test as base } from "../test";

/**
 * ${app}'s test data — bound clients of the signed-in role and disposable data (created before the
 * test, removed after) that its specs need without testing them. Only ${app}'s tests see these; the
 * shared chain under src/fixtures/ is the template's and never edited.
 */
export const test = base.extend({});

export { expect };
`,
    "pages.fixture.ts": `import { expect, test as base } from "./data.fixture";

/** ${app}'s Page Objects — one fixture per page its tests open, built on \`page\`. */
export const test = base.extend({});

export { expect };
`,
    "test.ts": `import { caseLinksOf } from "../../reporting/tms";

// What ${app}'s specs import: the shared chain plus ${app}'s own fixtures, and the links to its cases.
export { expect, test } from "./pages.fixture";

/** \`const tms = caseLinks(<folder>)\` once in a spec, then \`annotation: tms(101)\` — the URL comes from the map. */
export const caseLinks = (folder?: string | number) => caseLinksOf("${app}", folder);
`,
  };
  const lines = [];
  const dir = path.join(ROOT, "src", "fixtures", app);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) {
      lines.push(`= src/fixtures/${app}/${name} (kept)`);
      continue;
    }
    fs.writeFileSync(file, content);
    lines.push(`+ src/fixtures/${app}/${name}`);
  }
  lines.push(`${app}'s specs import { test, expect } from "src/fixtures/${app}/test".`);
  return lines;
}

// ── api:types ──────────────────────────────────────────────────────────────────────────────────────
// The methods openapi-typescript 6 writes; a path item's other fields are not operations.
const READ_METHODS = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);
const PATH_FIELDS = new Set(["summary", "description", "servers", "parameters", "$ref", "additionalOperations"]);

/**
 * The operations the generated types leave out without a word: methods openapi-typescript 6 does not
 * read — OpenAPI 3.2's `query`, a path item's `additionalOperations` — each { method, route }.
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

let openapiTS;

/**
 * The app's answer types from its contract (OpenAPI 3, read by core) in src/api/clients/<app>/contract.client.ts —
 * the app's clients take their answer types from it and tie their answer schemas to it (`fieldsOf`,
 * agents/rules/api.md §Response schemas). `fileOf(app)` names the file; `prepare()` an error line when the generator
 * is missing; `write()` the lines to print (throws when the types cannot be written; the file then stays).
 */
export const apiTypes = {
  fileOf: (app) => `src/api/clients/${app}/contract.client.ts`,
  async prepare() {
    try {
      ({ default: openapiTS } = await import("openapi-typescript"));
      return undefined;
    } catch {
      return "openapi-typescript is not installed — run npm install (package.json lists it).";
    }
  },
  async write({ app, address, contract }) {
    const file = apiTypes.fileOf(app);
    const full = path.join(ROOT, file);
    const before = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
    const types = await openapiTS(contract, { commentHeader: `// Written by npm run api:types from ${address} — never edited by hand: run it again when the API changes.\n` });
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, types);
    const schemas = Object.keys(contract.components?.schemas ?? {}).length;
    const what = before === types ? "unchanged" : before ? "updated — npm run typecheck names every place to update" : "written";
    const lines = [`${app}: ${file} ${what} (${schemas} answer types).`];
    const left = leftOut(contract);
    if (left.length) {
      const methods = [...new Set(left.map(({ method }) => method.toLowerCase()))].join(", ");
      const where = left.map(({ method, route }) => `${method.toUpperCase()} ${route}`);
      lines.push(`! ${app}: ${left.length} operations left out — methods openapi-typescript 6 does not read: ${methods} (${where.slice(0, 5).join(", ")}${where.length > 5 ? `, … ${where.length - 5} more` : ""}) — a client for one keeps hand-written types`);
    }
    return lines;
  },
};
