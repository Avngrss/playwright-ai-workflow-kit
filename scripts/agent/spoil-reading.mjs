/**
 * How `npm run verify` reads a spoiled check (scripts/agent/verify.mjs, "Can fail"): from the run summary's rows
 * (reports/run-summary.json `results[]`, scripts/pack/contracts.md §Run summary) against the spans the test list gave
 * before the spoil (§Test list: the test, its steps, its checks) — red at its line, red elsewhere, green (blind) or not
 * run. Apart from verify so a test can feed it results (bin/test/spoil-reading.test.mjs).
 */
import fs from "node:fs";

/**
 * Causes that are never the check itself (scripts/report/causes.json `notTheCheck`): the stand, the sign-in, a setting;
 * "test code" and "screenshot without a baseline" are a spoil that broke the test, not its check catching a wrong value.
 */
const NOT_THE_CHECK = new Set(
  JSON.parse(fs.readFileSync(new URL("../report/causes.json", import.meta.url), "utf8"))
    .causes.filter((cause) => cause.notTheCheck)
    .map(({ label }) => label),
);

/**
 * The answer's status, checked before a `check:` rule on the same line: "… answered 404 instead of 200". A spoiled
 * rule failing there is not proven — the rule never ran.
 */
const STATUS_FIRST = /answered \d{3} instead of \d{3}/;

/**
 * A spoiled line that checks the answer's status itself (`expect(answer.status).toBe(403)` → `toBe(200)`, `status: 403`
 * in an answer's options, `assert answer.status == 403`): the refusal it was written for (401, 403) reads as "sign-in or
 * access", yet on its own line that status is the check's subject — red at its line, not a stand cause.
 */
const CHECKS_STATUS = /\bstatus\b/;

/** The other-browser projects (firefox:<app>, webkit:<app>, mobile:<app>) — only --with-browsers runs them. */
export const browserOf = (project) => /^(firefox|webkit|mobile)(?::|$)/.exec(project ?? "")?.[1];

/** Whether lines a and b are one check: the same line, or both inside one check's span (the test list's `checks[]`). */
export function oneCheck(checks, a, b) {
  return a === b || (checks ?? []).some(({ line, endLine }) => line <= Math.min(a, b) && Math.max(a, b) <= endLine);
}

/**
 * Whether an app's stand smoke failed in the run (its smoke:<app> project): its other tests then did not run. The account
 * checks (sign-in:<app>) stop nothing.
 */
export const smokeFailed = ({ tests }) => tests.some(({ layer, project, status }) => layer === "smoke" && String(project ?? "smoke").split(":")[0] === "smoke" && status === "failed");
/** A test the runner did not run (its app's stand smoke failed, the run was cut off) has a row with `ran: false`. */
export const ran = (result) => result.ran !== false;

/**
 * A listed test's result when it ran — in its app's own project when it also ran in another browser. Matched by its
 * file and line, and by its title unless the title is built in code (the list keeps `${…}`, the run names it).
 */
export const resultOf = (run, file, test) => {
  const of = run.tests.filter((result) => result.file === file && result.line === test.line && (test.dynamicTitle || result.title === test.title) && ran(result));
  return of.find(({ project }) => !browserOf(project)) ?? of[0];
};

/**
 * The line as it is written in for a spoil: a text given without leading whitespace keeps the original line's
 * indentation (an indentation-sensitive language reads a dedented line as another block); one given with it stays as is.
 */
export const spoiledLine = (original, text) => (/^\s/.test(text) ? text : `${/^[ \t]*/.exec(original)[0]}${text}`);

/** A known bug's cause as the report words it, its ticket kept ("known bug SHOP-12"): the message's Cause line. */
const causeOf = (result) => (result.cause?.startsWith("known bug") ? (/^Cause: (.+)$/m.exec(result.message ?? "")?.[1] ?? result.cause) : (result.cause ?? undefined));

/**
 * What a spoiled check did: red at its line, red elsewhere, green (blind) or not run. `item` — the spoil: its file,
 * line and spoiled text, the test(s) holding it (`line`, `end`, `checks` — the test list's, taken before the spoil) and
 * the step around it; `run` — the run summary's rows (`tests`), its errors outside any test (`errors`) and the output.
 */
export function readSpoil(item, run) {
  const outcomes = item.tests.map((test) => {
    const result = resultOf(run, item.file, test);
    if (!result) {
      const why = smokeFailed(run)
        ? "the app's stand smoke failed — the stand did not answer"
        : (run.errors ?? []).some(({ file }) => file === item.file)
          ? "the spoiled spec does not load (a syntax error) — give the whole line as written, its brackets and indentation kept"
          : "it did not run — test-results/verify.log says why";
      return { result: "not run", why };
    }
    const message = result.message ?? "";
    if (result.status === "passed") return { result: "green — blind", why: "it passes with the spoiled line" };
    if (result.status === "skipped" && !/^Known bug/.test(message)) return { result: "not run", why: "skipped" };
    const cause = causeOf(result);
    // The innermost frame inside the test itself (the run summary's frameLine) — a helper's frames (another file, or the
    // spec's own functions outside the test) are passed over: the test's line that called it is the one that counts.
    const { line: from, end: to } = test;
    const frame = result.frameLine != null && from <= result.frameLine && result.frameLine <= to ? result.frameLine : undefined;
    const steps = result.failedSteps ?? [];
    const inItsStep = item.step !== undefined && steps.includes(item.step.title);
    const onLine = frame ? oneCheck(test.checks, frame, item.line) || (frame === item.step?.line && inItsStep) : inItsStep;
    const where = frame ? `${item.file}:${frame}` : steps.length ? `step "${steps.at(-1)}"` : "before its first step";
    // A spoiled `check:` rule whose answer failed its status first: the rule never ran, whatever the line.
    const statusFirst = /\bcheck:/.test(item.text ?? "") && !/\bstatus:/.test(item.text ?? "") && STATUS_FIRST.exec(message)?.[0];
    if (onLine && statusFirst) return { result: "red elsewhere", failedAt: where, cause, why: `the answer's status failed before the spoiled check (${statusFirst}) at ${where}` };
    const refusalChecked = cause === "sign-in or access" && CHECKS_STATUS.test(item.text ?? "");
    if (onLine && (!NOT_THE_CHECK.has(cause) || refusalChecked)) return { result: "red at its line", failedAt: where, cause };
    return { result: "red elsewhere", failedAt: where, cause, why: `${cause ?? "failed"} at ${where}` };
  });
  return outcomes.find(({ result }) => result !== "red at its line") ?? outcomes[0];
}
