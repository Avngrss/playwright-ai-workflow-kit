import { inProgress, read, uncommitted } from "../../../gate/context.mjs";
import { statementsOf, workingStatementsOf } from "../reader.mjs";

/**
 * A UI test reads as its case (agents/rules/specs.md): it acts through Page
 * Object methods and compares readers with shown<Block>(…), shaping no data itself. A spec being
 * written fails; a committed one is warned, not reworked for a later rule.
 */

const STEP_GUIDE = 8;

// What a reader would have to decode, each with the words the message uses.
const SHAPING = [
  // A function with parameters; an action handed over (`() => …`), a test's or hook's fixtures and a
  // mock's route handler are not.
  ["a function with parameters", /(?<!\basync\s*)(\((?=[^()]*[^\s()])[^()]*\)|\b[A-Za-z_$][\w$]*)\s*=>/],
  ["a list shaped", /\.(map|filter|flatMap|flat|reduce|some|every|find|findIndex|sort|slice)\(|new Set\(|Object\.(fromEntries|keys|values|entries|groupBy)\(/],
  ["a value converted", /\.(toFixed|toUpperCase|toLowerCase|trim|padStart|padEnd|split|join|replace)\(/],
  ["?? or ! on data", /\?\?|[\w\])]!(?=[.),;\]\s])/],
  ["a value picked from (await …)", /(^|[^\w)\]$])\(\s*await\s/],
];

// Words inside a text are not code: the text of a '…', a "…" and a `…` is blanked, while a template's `${…}`
// stays code; comments (blanked too with `dropComments`) and regular expressions stay as written, their quotes and
// backticks read as nothing; line breaks are kept, so the lines named stay right. A mock's route handler is the one function with a parameter a
// spec keeps.
// A `/` starts a regular expression after one of these, or after a keyword; else it divides.
const BEFORE_REGEX = new Set([..."([,=:!&|?{};+-*%<>~^"]);
const KEYWORDS_BEFORE_REGEX = new Set(["return", "typeof", "case", "in", "of", "void", "delete", "throw", "new", "yield", "await"]);
export function blankTexts(text, { dropComments = false } = {}) {
  let out = "";
  let at = 0;
  let previous = "";
  let word = "";
  const blank = (part) => part.replace(/[^\r\n]/g, "");
  // A regular expression from `at`: its end, or -1 when this `/` divides.
  const regexEnd = () => {
    if (!(previous === "" || BEFORE_REGEX.has(previous) || (/[\w$]/.test(previous) && KEYWORDS_BEFORE_REGEX.has(word)))) return -1;
    let end = at + 1;
    let inClass = false;
    while (end < text.length && text[end] !== "\n") {
      if (text[end] === "\\") end += 2;
      else if (text[end] === "[") (inClass = true), (end += 1);
      else if (text[end] === "]") (inClass = false), (end += 1);
      else if (text[end] === "/" && !inClass) return end + 1 + (/^[a-z]*/.exec(text.slice(end + 1))?.[0].length ?? 0);
      else end += 1;
    }
    return -1;
  };
  const code = (inTemplate) => {
    let depth = 0;
    while (at < text.length) {
      const char = text[at];
      const next = text[at + 1];
      if (inTemplate && char === "}" && depth === 0) {
        out += "}";
        at += 1;
        previous = "}";
        return;
      }
      if (char === "/" && (next === "/" || next === "*")) {
        const end = next === "/" ? text.indexOf("\n", at) : text.indexOf("*/", at + 2) + 2;
        const stop = end <= at ? text.length : end;
        out += dropComments ? blank(text.slice(at, stop)) : text.slice(at, stop);
        at = stop;
        continue;
      }
      if (char === "/") {
        const end = regexEnd();
        if (end > 0) {
          out += text.slice(at, end);
          at = end;
          previous = "/";
          word = "";
          continue;
        }
      }
      if (char === '"' || char === "'") {
        let end = at + 1;
        while (end < text.length && text[end] !== char && text[end] !== "\n") end += text[end] === "\\" ? 2 : 1;
        out += '""';
        // An unclosed quote ends at its line: the line break stays, read as code.
        at = text[end] === char ? end + 1 : end;
        previous = char;
        word = "";
        continue;
      }
      if (char === "`") {
        template();
        previous = "`";
        word = "";
        continue;
      }
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      const before = text[at - 1] ?? "";
      out += char;
      at += 1;
      if (/[\w$]/.test(char)) word = /[\w$]/.test(before) ? word + char : char;
      if (!/\s/.test(char)) previous = char;
    }
  };
  const template = () => {
    out += "`";
    at += 1;
    while (at < text.length) {
      const char = text[at];
      if (char === "\\") {
        out += blank(text.slice(at, at + 2));
        at += 2;
      } else if (char === "`") {
        out += "`";
        at += 1;
        return;
      } else if (char === "$" && text[at + 1] === "{") {
        out += "${";
        at += 2;
        code(true);
      } else {
        out += blank(char);
        at += 1;
      }
    }
  };
  code(false);
  return out;
}
const asCode = (text) => blankTexts(text).replace(/\(\s*route\s*\)\s*=>/g, "() =>");
const isComment = (text) => /^(\/\/|\/\*|\*)/.test(text);

function readsAsItsCase(files, report) {
  const changed = inProgress();
  for (const spec of [...files.ui, ...files.e2e]) {
    const written = !changed || changed.has(spec);
    const statements = statementsOf(asCode(read(spec))).filter(({ text }) => !isComment(text) && !text.startsWith("import "));

    const found = SHAPING.map(([words, pattern]) => [words, statements.filter(({ text }) => pattern.test(text)).map(({ line }) => line)]).filter(([, lines]) => lines.length);
    if (found.length) {
      const where = found.map(([words, lines]) => `${words} (line${lines.length > 1 ? "s" : ""} ${lines.slice(0, 4).join(", ")}${lines.length > 4 ? ", …" : ""})`).join("; ");
      const message = `the test shapes data itself: ${where} — a UI test reads as its case: an action of the case is a Page Object method, a block is one check of its read() against shown<Block>(…) in src/assertions/<app>/ (agents/rules/specs.md §A UI test reads as its case)`;
      if (written) report.fail(spec, message);
      else report.warn(spec, message);
    }

    if (!written) continue;
    // A step runs from its `test.step(…, … => {` to the closing line at the same indentation.
    const lines = read(spec).split(/\r?\n/);
    const working = workingStatementsOf(read(spec));
    const indent = (line) => /^\s*/.exec(line)[0].length;
    for (const step of statements.filter(({ text }) => /\btest\.step\(/.test(text) && text.endsWith("{"))) {
      const start = step.line - 1;
      const end = lines.findIndex((line, index) => index > start && line.trim().startsWith("}") && indent(line) <= indent(lines[start]));
      const size = working.filter(({ line }) => line > step.line && line <= end).length;
      if (size > STEP_GUIDE) report.warn(spec, `the step at line ${step.line} has ~${size} statements (guide ≤ ${STEP_GUIDE}) — a step is one action of the case and its checks`);
    }
  }
}

/**
 * A check is an `expect` in the test's own step, where a reader sees it
 * (agents/rules/code.md §Checks in the step): an app's rule in src/assertions/<app>/ returns what
 * it found — a value, the list of what breaks the rule — and the step expects it. The kit's shared
 * helpers keep their older `expect…` forms for older tests. A rule file created now (not yet committed) fails;
 * an older one is warned, not reworked for a later rule — it moves over when it is changed.
 */
const HIDDEN_CHECKS = ["expectJson", "expectStatus", "expectAnswer", "expectSignedIn", "expectSentToSignIn", "expectToast", "expectSorted", "expectEveryItemMatches"];
const APP_ASSERTIONS = /[\\/]src[\\/]assertions[\\/](?!shared[\\/])/;
/**
 * A check: `expect(…)`, `expect.soft(…)`, `expect.poll(…)` — never an expected value built with an asymmetric matcher
 * (`expect.arrayContaining(…)`, `expect.objectContaining(…)`, `expect.any(…)`…), which checks nothing by itself.
 */
export const CHECK_CALL = /(?<![.\w$])expect(?:\.(?!(?:any|anything|arrayContaining|objectContaining|stringContaining|stringMatching|closeTo|not)\b)\w+)?\s*\(/;

function checksInStep(files, report) {
  const code = uncommitted("src");
  for (const file of files.support.filter((path) => APP_ASSERTIONS.test(path))) {
    // Comments blanked first: `return rows; // the step: expect(rows).toEqual([])` holds no check.
    const lines = statementsOf(blankTexts(read(file), { dropComments: true }))
      .filter(({ text }) => CHECK_CALL.test(text))
      .map(({ line }) => line);
    if (!lines.length) continue;
    const message = `checks inside (expect at line${lines.length > 1 ? "s" : ""} ${lines.slice(0, 4).join(", ")}${lines.length > 4 ? ", …" : ""}) — return what was found (a value, or the list of what breaks the rule) and expect it in the test's step, or hand it to answerTo's check:, which expects it empty: a check the step does not show is one a reader cannot see (agents/rules/code.md §Checks in the step)`;
    if (!code || code.added.has(file)) report.fail(file, message);
    else report.warn(file, message);
  }

  const specs = uncommitted("tests");
  for (const spec of files.specs.filter((path) => !specs || specs.changed.has(path))) {
    const text = asCode(read(spec));
    const hidden = HIDDEN_CHECKS.filter((name) => new RegExp(`\\b${name}\\s*[(<]`).test(text));
    if (hidden.length) {
      report.warn(spec, `${hidden.join(", ")} check${hidden.length > 1 ? "" : "s"} inside a helper — check in the step: answerOf(…) then expect(answer.status, answer.says), expect.poll(() => signedIn(…)), expect(toastWith(…)).toBeVisible(), expect(outOfOrder(…)).toBe("none") (agents/rules/code.md §Checks in the step)`);
    }
  }
}

export const readingRules = [readsAsItsCase, checksInStep];
