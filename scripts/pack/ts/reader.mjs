import { CASE_PREFIX } from "../../gate/plans.mjs";

/**
 * How the TypeScript pack reads its source: a spec's tests, tags, describes, roles, locks and case links, a bracket's
 * end, a file's statements. The test lister (scripts/pack/ts.mjs) and the pack's gate rules (scripts/pack/ts/gate/)
 * read a spec through these — core never parses test source.
 */

/** Tags a spec gives its tests: `tag: ["@ui", "@regression"]` or `tag: "@smoke"`. */
export function tagsOf(content) {
  const lists = [...content.matchAll(/tag\s*:\s*\[([^\]]*)\]/g)].map((m) => m[1]);
  const single = [...content.matchAll(/tag\s*:\s*["'`](@[a-z0-9-]+)["'`]/gi)].map((m) => m[1]);
  return new Set([...lists.flatMap((list) => [...list.matchAll(/["'`](@[a-z0-9-]+)["'`]/gi)].map((m) => m[1])), ...single].map((tag) => tag.toLowerCase()));
}

/** A title as written: from its opening quote to the same quote — an apostrophe ("the parent's …") stays in it. */
const TITLE = /^(["'`])((?:\\.|(?!\1)[^\\])*)\1/;

/** Where the bracket opening at `open` closes, strings and comments skipped; the text's end when it never does. */
function closingOf(content, open) {
  const pair = { "{": "}", "(": ")", "[": "]" }[content[open]];
  let depth = 0;
  for (let index = open; index < content.length; index += 1) {
    const char = content[index];
    if (char === "/" && (content[index + 1] === "/" || content[index + 1] === "*")) {
      const end = content[index + 1] === "/" ? content.indexOf("\n", index) : content.indexOf("*/", index) + 1;
      if (end <= 0) return content.length;
      index = end;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      const end = TITLE.exec(content.slice(index))?.[0].length;
      if (end) index += end - 1;
      continue;
    }
    if (char === content[open]) depth += 1;
    if (char === pair && --depth === 0) return index;
  }
  return content.length;
}

/** Each `test.describe("…", { tag, annotation }, () => { … })` with options: the options' text and where its block runs. */
function describesOf(content) {
  const found = [];
  for (const match of content.matchAll(/\btest\.describe(?:\.\w+)?\(\s*(["'`])(?:\\.|(?!\1)[^\\])*\1\s*,\s*(?=\{)/g)) {
    const optionsAt = match.index + match[0].length;
    const options = content.slice(optionsAt, closingOf(content, optionsAt) + 1);
    const arrow = content.indexOf("=>", optionsAt + options.length);
    const open = arrow === -1 ? -1 : content.indexOf("{", arrow);
    if (open !== -1) found.push({ options, start: open, end: closingOf(content, open) });
  }
  return found;
}

/**
 * Each test a spec declares: its title, its own options (tags, annotations), what its describes declare
 * (`inherited`), every tag it runs with (its own and its describes'), its line (0-based), the offset of its
 * `test(` (`start`) and its text up to the next test. `declared: true` adds the tests declared switched off —
 * `test.skip("…", …)` / `test.fixme("…", …)`, which the runner lists too — each with `declaredAs` ("skip" · "fixme",
 * null for a plain test) and `callee` (the text before its bracket); the gate's own readings never take them.
 */
export function testsOf(content, { declared = false } = {}) {
  const describes = describesOf(content);
  const calls = [...content.matchAll(declared ? /\btest(?:\.(skip|fixme))?\(\s*(?=["'`])/g : /\btest\(\s*(?=["'`])/g)];
  const starts = calls.map((match) => match.index);
  return starts.map((start, index) => {
    const declaredAs = calls[index][1] ?? null;
    const callee = declaredAs ? `test.${declaredAs}` : "test";
    const chunk = content.slice(start, starts[index + 1]).slice(callee.length).replace(/^\(\s*/, "");
    const title = TITLE.exec(chunk)?.[2] ?? "";
    const options = chunk.slice(0, chunk.search(/\basync\b|=>/) + 1 || undefined);
    const inherited = describes.filter(({ start: from, end }) => start > from && start < end).map((describe) => describe.options).join("\n");
    const tags = new Set([...tagsOf(inherited), ...tagsOf(options)]);
    const test = { title, options, inherited, tags, line: content.slice(0, start).split("\n").length - 1, start, body: chunk };
    return declared ? { ...test, callee, declaredAs } : test;
  });
}

/**
 * A screenshot checkpoint in a file of its own (`<feature>-visual.ui.spec.ts`, agents/rules/specs.md
 * "Visual checkpoints"): it checks how a state looks — no second test of its scenario, not held to its route.
 */
export const isVisualCheckpoint = (spec, tags) => /-visual\.ui\.spec\.ts$/.test(spec) && tags.has("@visual");

/** The role a test runs as: the nearest `test.use({ role })` above it in a block still open there (indentation tells). */
export function roleAt(lines, line) {
  const indent = (text) => text.length - text.trimStart().length;
  let floor = indent(lines[line]);
  for (let index = line - 1; index >= 0; index--) {
    if (!lines[index].trim()) continue;
    const role = /test\.use\(\s*\{[^}]*\brole\s*:\s*["'`]([^"'`]+)["'`]/.exec(lines[index]);
    if (role && indent(lines[index]) <= floor) return role[1];
    floor = Math.min(floor, indent(lines[index]));
  }
  return undefined;
}

/** The offset where the bracket opened at `from` closes — strings, comments and template literals skipped; -1 when it never does. */
export function closeOf(source, from) {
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

/** Locks a spec declares: `lock: "name"` or `lock: ["a", "b"]`, on a test or a describe. */
export function locksOf(content) {
  const lists = [...content.matchAll(/\block\s*:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((v) => v[1]));
  const single = [...content.matchAll(/\block\s*:\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
  return new Set([...lists, ...single]);
}

/** The case numbers a test links in its own options: tms(101), tms("TC-101"), tms("PROJ-T101"), or a case URL spelled out. */
export function caseLinksIn(options) {
  const viaHelper = [...options.matchAll(new RegExp(`\\btms\\(\\s*["'\`]?(?:${CASE_PREFIX})?(\\d+)`, "g"))].map((match) => match[1]);
  const spelled = [...options.matchAll(/type:\s*["'`]tms["'`]\s*,\s*description:\s*["'`]([^"'`$]+)["'`]/g)].map((match) => /(\d+)\D*$/.exec(match[1])?.[1]);
  return [...new Set([...viaHelper, ...spelled].filter(Boolean))];
}

// A line ending in an opener, a comma or an operator — or starting with a closer, a dot or an
// operator — continues the statement before it. A `{` ending a line opens an object only after `(`,
// `[`, `,`, `=`, `:`, `?` or `return`; otherwise it opens a block (a function body, a branch, a class),
// and the block's lines are statements of their own.
const OBJECT_OPENER = /(^|[([,=:?]|\breturn)\s*\{$/;
const opensBlock = (text) => text.endsWith("{") && !OBJECT_OPENER.test(text);
const CONTINUED = /[([{,=?:&|+*/-]$/;
const CONTINUING = /^[.)\]}?:&|]/;
const isComment = (text) => /^(\/\/|\/\*|\*)/.test(text);
// The same code laid out on one line or on several: no space inside brackets, no trailing comma.
const normalized = (text) => text.replace(/([([{])\s+/g, "$1").replace(/\s+([)\]}])/g, "$1").replace(/,([)\]}])/g, "$1").replace(/\s+\./g, ".");

/**
 * The file's statements, one line each, with the line each starts on — a call or an object the
 * formatter laid over several lines reads as it would on one, so a copy is found however it is laid out.
 */
export function statementsOf(text) {
  const statements = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const previous = statements.at(-1);
    const joins =
      previous &&
      !isComment(line) &&
      !isComment(previous.text) &&
      !opensBlock(previous.text) &&
      !previous.text.endsWith(";") &&
      (CONTINUED.test(previous.text) || CONTINUING.test(line));
    if (joins) previous.text = `${previous.text} ${line}`;
    else statements.push({ text: line, line: index + 1 });
  });
  return statements.map(({ text: statement, line }) => ({ text: isComment(statement) ? statement : normalized(statement), line }));
}

/** The statements that do something — what sizes count: comments and lines that only close a block (`});`) left out. */
export const workingStatementsOf = (text) => statementsOf(text).filter(({ text: statement }) => !isComment(statement) && !/^[)\]}][)\]};,]*$/.test(statement));
