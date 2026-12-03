import { core } from "../core.mjs";
import { factsOf, gateOf } from "./facts.mjs";

const { inProgress, uncommitted } = await core("gate/context.mjs");

/**
 * A UI test reads as its case (agents/rules/specs.md): it acts through Page Object methods and compares readers with
 * shown_<block>(…), shaping no data itself. A spec being written fails; a committed one is warned, not reworked for a
 * later rule. The TypeScript pack's rules (scripts/pack/ts/gate/reading.mjs) on the shapes Python's ast finds in each
 * statement (read_source.py `shapes`).
 */

const STEP_GUIDE = 8;

// What a reader would have to decode, each with the words the message uses: a lambda or nested def with parameters (a
// mock's route handler `lambda route: …` is not); a comprehension, map/filter/sorted/sum/any/all/next/set…, a slice,
// .keys/.values/.items/.sort/.index; .upper/.lower/.strip/.split/.join/.replace…, round(, a format spec; `x or ""` and
// cast(…); a field or an item taken from a call's result (`po.read()[0]`, `po.read().total`).
const SHAPING = [
  ["a function with parameters", "function"],
  ["a list shaped", "list"],
  ["a value converted", "converted"],
  ["or-default or cast on data", "default"],
  ["a value picked from a call (f()[0], f().x)", "picked"],
];

function readsAsItsCase(files, report) {
  const changed = inProgress();
  for (const spec of [...files.ui, ...files.e2e]) {
    const written = !changed || changed.has(spec);
    const statements = gateOf(spec).statements.filter(({ kind }) => !["Import", "ImportFrom", "decorator"].includes(kind));

    const found = SHAPING.map(([words, shape]) => [words, statements.filter(({ shapes }) => shapes.includes(shape)).map(({ line }) => line)]).filter(([, lines]) => lines.length);
    if (found.length) {
      const where = found.map(([words, lines]) => `${words} (line${lines.length > 1 ? "s" : ""} ${lines.slice(0, 4).join(", ")}${lines.length > 4 ? ", …" : ""})`).join("; ");
      const message = `the test shapes data itself: ${where} — a UI test reads as its case: an action of the case is a Page Object method, a block is one check of its read() against shown_<block>(…) in src/assertions/<app>/ (agents/rules/specs.md §A UI test reads as its case)`;
      if (written) report.fail(spec, message);
      else report.warn(spec, message);
    }

    if (!written) continue;
    for (const step of factsOf(spec).tests.flatMap((test) => test.steps)) {
      const size = statements.filter(({ line }) => line > step.line && line <= step.endLine).length;
      if (size > STEP_GUIDE) report.warn(spec, `the step at line ${step.line} has ~${size} statements (guide ≤ ${STEP_GUIDE}) — a step is one action of the case and its checks`);
    }
  }
}

/**
 * A check is an `expect` or an `assert` in the test's own step, where a reader sees it (agents/rules/code.md §Checks
 * in the step): an app's rule in src/assertions/<app>/ returns what it found — a value, the list of what breaks the
 * rule — and the step checks it. A rule file created now (not yet committed) fails; an older one is warned — it moves
 * over when it is changed. The older `expect_…` helpers (expect_json, expect_toast, …) are warned in a spec being typed.
 */
const HIDDEN_CHECKS = ["expect_json", "expect_status", "expect_answer", "expect_signed_in", "expect_sent_to_sign_in", "expect_toast", "expect_sorted", "expect_every_item_matches"];
const APP_ASSERTIONS = /[\\/]src[\\/]assertions[\\/](?!shared[\\/])/;
const CHECK_CALLS = new Set(["expect", "poll", "expect_screenshot"]);

function checksInStep(files, report) {
  const code = uncommitted("src");
  for (const file of files.support.filter((path) => APP_ASSERTIONS.test(path))) {
    const facts = gateOf(file);
    const lines = [...new Set([...facts.statements.filter(({ kind }) => kind === "Assert").map(({ line }) => line), ...facts.calls.filter(({ name }) => CHECK_CALLS.has(name)).map(({ line }) => line)])].sort((a, b) => a - b);
    if (!lines.length) continue;
    const message = `checks inside (expect or assert at line${lines.length > 1 ? "s" : ""} ${lines.slice(0, 4).join(", ")}${lines.length > 4 ? ", …" : ""}) — return what was found (a value, or the list of what breaks the rule) and expect it in the test's step, or hand it to answer_to's check=, which expects it empty: a check the step does not show is one a reader cannot see (agents/rules/code.md §Checks in the step)`;
    if (!code || code.added.has(file)) report.fail(file, message);
    else report.warn(file, message);
  }

  const specs = uncommitted("tests");
  for (const spec of files.specs.filter((path) => !specs || specs.changed.has(path))) {
    const text = gateOf(spec).bare;
    const hidden = HIDDEN_CHECKS.filter((name) => new RegExp(`\\b${name}\\s*\\(`).test(text));
    if (hidden.length) {
      report.warn(spec, `${hidden.join(", ")} check${hidden.length > 1 ? "" : "s"} inside a helper — check in the step: answer = answer_of(…) then assert answer.status == 200, answer.says; poll(lambda: signed_in(…)).to_be(True), expect(toast_with(…)).to_be_visible(), assert out_of_order(…) == "none" (agents/rules/code.md §Checks in the step)`);
    }
  }
}

export const readingRules = [readsAsItsCase, checksInStep];
