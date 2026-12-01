/**
 * How `npm run verify` reads a spoiled check (scripts/agent/verify.mjs, "Can fail"): from the run's own results,
 * red at its line, red elsewhere, green (blind) or not run. Apart from verify so a test can feed it results
 * (bin/test/spoil-reading.test.mjs).
 */

/**
 * Causes that are never the check itself (src/reporting/failure-cause.ts): the stand, the sign-in, a setting;
 * "test code" and "screenshot without a baseline" are a spoil that broke the test, not its check catching a wrong value.
 */
const NOT_THE_CHECK = new Set(["setting missing", "stand unavailable", "out of time", "sign-in or access", "server error", "stand data", "cleanup", "test code", "screenshot without a baseline"]);

/**
 * The answer's status, checked before a `check:` rule on the same line: "… answered 404 instead of 200". A spoiled
 * rule failing there is not proven — the rule never ran.
 */
const STATUS_FIRST = /answered \d{3} instead of \d{3}/;

const posix = (file) => file.replace(/\\/g, "/");

/** The other-browser projects of playwright.config.ts (firefox:<app>, webkit:<app>, mobile:<app>) — only --with-browsers runs them. */
export const browserOf = (project) => /^(firefox|webkit|mobile)(?::|$)/.exec(project ?? "")?.[1];

/** Whether lines a and b are one statement: no line between them ends one (";") or opens a block ("=> {", ") {"). */
export function oneStatement(lines, a, b) {
  const [from, to] = a < b ? [a, b] : [b, a];
  for (let at = from; at < to; at += 1) {
    const text = (lines[at - 1] ?? "").replace(/(^|\s)\/\/.*$/, "").trimEnd();
    if (/;$/.test(text) || /(=>|\)|\belse|\btry|\bfinally|\bdo)\s*\{$/.test(text)) return false;
  }
  return true;
}

export const smokeFailed = ({ tests }) => tests.some(({ file, status }) => file.startsWith("tests/smoke/") && (status === "failed" || status === "broken"));
const causeOf = (result) => /^Cause: (.+)$/m.exec(result.statusDetails?.message ?? "")?.[1];
const failedSteps = (steps = []) => steps.flatMap((step) => (step.status === "failed" || step.status === "broken" ? [step.name, ...failedSteps(step.steps)] : []));
// A test Playwright did not run (its app's sign-in smoke failed, the run was cut off) still gets a
// "skipped" Allure result — one without a reason: a skip on purpose always gives one (the gate refuses
// test.skip() without it) and a known bug carries its verdict. Such a result is no run.
export const ran = (result) => result.status !== "skipped" || !!result.statusDetails?.message;

/** A test's result when it ran — in its app's own project when it also ran in another browser. */
export const resultOf = (run, file, title) => {
  const of = run.tests.filter((result) => result.file === file && result.name === title && ran(result));
  return of.find(({ project }) => !browserOf(project)) ?? of[0];
};

/**
 * What a spoiled check did: red at its line, red elsewhere, green (blind) or not run. `item` — the spoil: its file,
 * line, spoiled text, the spec's lines and the test(s) holding it; `run` — the run's results (`tests`) and output.
 */
export function readSpoil(item, run) {
  const outcomes = item.tests.map(({ title }) => {
    const result = resultOf(run, item.file, title);
    if (!result) {
      const why = smokeFailed(run)
        ? "the app's sign-in smoke failed"
        : /SyntaxError|Unexpected token|Transform failed/.test(run.out ?? "")
          ? "the spoiled spec does not load (a syntax error) — give the whole line, its brackets kept"
          : "it did not run — test-results/verify.log says why";
      return { result: "not run", why };
    }
    const message = result.statusDetails?.message ?? "";
    if (result.status === "passed") return { result: "green — blind", why: "it passes with the spoiled line" };
    if (result.status === "skipped" && !/^Known bug/.test(message)) return { result: "not run", why: "skipped" };
    const cause = causeOf(result);
    // The innermost frame inside the test itself — a helper's frames (another file, or the spec's own
    // functions outside the test) are passed over: the test's line that called it is the one that counts.
    const [{ line: from, end: to }] = item.tests;
    const frame = [...(result.statusDetails?.trace ?? "").matchAll(/([^\s()]+?\.[cm]?[jt]s):(\d+):\d+/g)]
      .filter(([, file]) => posix(file).endsWith(item.file))
      .map(([, , line]) => Number(line))
      .find((line) => from <= line && line <= to);
    const steps = failedSteps(result.steps);
    const inItsStep = item.step !== undefined && steps.includes(item.step.title);
    const onLine = frame ? oneStatement(item.lines, frame, item.line) || (frame === item.step?.line && inItsStep) : inItsStep;
    const where = frame ? `${item.file}:${frame}` : steps.length ? `step "${steps.at(-1)}"` : "before its first step";
    // A spoiled `check:` rule whose answer failed its status first: the rule never ran, whatever the line.
    const statusFirst = /\bcheck:/.test(item.text ?? "") && !/\bstatus:/.test(item.text ?? "") && STATUS_FIRST.exec(message)?.[0];
    if (onLine && statusFirst) return { result: "red elsewhere", failedAt: where, cause, why: `the answer's status failed before the spoiled check (${statusFirst}) at ${where}` };
    if (onLine && !NOT_THE_CHECK.has(cause)) return { result: "red at its line", failedAt: where, cause };
    return { result: "red elsewhere", failedAt: where, cause, why: `${cause ?? "failed"} at ${where}` };
  });
  return outcomes.find(({ result }) => result !== "red at its line") ?? outcomes[0];
}
