/**
 * reports/last-results.json — each test's last result, merged by every run (core, from the run summary's `results[]`,
 * scripts/pack/contracts.md §Run summary): a test the run holds gets its result now, the others keep theirs, so one
 * app's run never blanks another's (suite:coverage and plan:confirm read it). A test the runner did not run (`ran:
 * false`) keeps its earlier result; a test whose spec is gone leaves. A run with a spoiled line (verify's can-fail,
 * AQA_SPOILED_RUN) says nothing of the tests as written: none. Each row: { app, file, title, project, status, at } —
 * `status` as the report shows it (a known bug is skipped), `at` when the run started.
 */
import fs from "node:fs";
import path from "node:path";

export const LAST_RESULTS = path.join("reports", "last-results.json");
const SUMMARY = path.join("reports", "run-summary.json");
const key = ({ file, title, project }) => `${file}|${title}|${project ?? ""}`;

/**
 * The rows a run summary gives last-results.json: every test it ran, in every project, stamped with the run's start.
 * A pass on a retry is kept as failed, as the report never shows it: an unstable test stays visible to test:failed and coverage.
 */
export function lastResultsOf(summary) {
  const at = summary?.startedAt ? new Date(summary.startedAt).toISOString() : new Date().toISOString();
  return (summary?.results ?? []).filter(({ ran }) => ran).map(({ app, file, title, project, status, passedOnRetry }) => ({ app: app ?? undefined, file, title, project: project ?? undefined, status: passedOnRetry ? "failed" : status, at }));
}

/** The kept results — `[]` before any run, undefined when there is no file at all. */
export function readLastResults(root = process.cwd()) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, LAST_RESULTS), "utf8")).tests ?? [];
  } catch {
    return undefined;
  }
}

/**
 * Merges the run summary into reports/last-results.json — only a summary written at or after `since` (ms; the run's
 * start), so a run that wrote none (a load error, `--list`) changes nothing. Never throws: a run's results stay its own.
 */
export function keepLastResults(root = process.cwd(), { since = 0 } = {}) {
  if (process.env.AQA_SPOILED_RUN) return;
  try {
    const summaryFile = path.join(root, SUMMARY);
    if (!fs.existsSync(summaryFile) || fs.statSync(summaryFile).mtimeMs < since) return;
    const rows = lastResultsOf(JSON.parse(fs.readFileSync(summaryFile, "utf8")));
    const results = new Map((readLastResults(root) ?? []).map((result) => [key(result), result]));
    for (const row of rows) results.set(key(row), row);
    const tests = [...results.values()].filter((result) => fs.existsSync(path.join(root, result.file))).sort((a, b) => key(a).localeCompare(key(b)));
    fs.mkdirSync(path.join(root, "reports"), { recursive: true });
    fs.writeFileSync(path.join(root, LAST_RESULTS), JSON.stringify({ tests }, null, 2));
  } catch {
    // An unreadable summary: the kept results stay as they were.
  }
}
