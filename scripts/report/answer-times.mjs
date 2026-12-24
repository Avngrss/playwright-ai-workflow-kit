/**
 * Which requests answered slower than their usual on this machine — core, after each `npm test*` run
 * (scripts/run-tests.mjs). The pack's run summary holds every xhr and fetch answer's time by request, its ids folded
 * (`answerTimes[]`: `{ where, answers, median }`, scripts/pack/contracts.md §Run summary); this keeps each run's medians
 * in state/answer-times.json (per machine, git-ignored, the last KEEP runs) and names a request whose median now is over
 * FACTOR × the median of its last LAST runs — at least MIN_RUNS of them, and at least FLOOR_MS slower, so a 10 ms
 * answer at 25 ms is not news. The rows go into the summary (`slowerThanUsual[]`) and one line under run-summary.md.
 * A spoiled run (verify's can-fail, AQA_SPOILED_RUN) and a run that wrote no summary add nothing.
 */
import fs from "node:fs";
import path from "node:path";

export const HISTORY = path.join("state", "answer-times.json");
export const KEEP = 30;
export const LAST = 10;
export const MIN_RUNS = 3;
export const FACTOR = 2;
export const FLOOR_MS = 200;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.floor((sorted[middle - 1] + sorted[middle]) / 2);
};

/** The requests of `rows` (this run's answerTimes) slower than their usual in `runs` (the history's, oldest first). */
export function slowerThanUsual(runs, rows) {
  return (rows ?? [])
    .flatMap(({ where, median: now }) => {
      const earlier = runs.flatMap(({ answers }) => (typeof answers?.[where] === "number" ? [answers[where]] : [])).slice(-LAST);
      if (earlier.length < MIN_RUNS) return [];
      const usual = median(earlier);
      return now > FACTOR * usual && now - usual >= FLOOR_MS ? [{ where, now, usual, runs: earlier.length }] : [];
    })
    .sort((a, b) => b.now / Math.max(b.usual, 1) - a.now / Math.max(a.usual, 1));
}

const seconds = (ms) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1).replace(/0$/, "")} s`;

/** The summary's line: the slowest against its usual first, five at most. */
export function slowerLine(rows) {
  if (!rows?.length) return undefined;
  const shown = rows.slice(0, 5).map(({ where, now, usual, runs }) => `${where} ${seconds(now)} (usual ${seconds(usual)}, ${runs} runs)`);
  return `🐌 Slower than its usual (over ${FACTOR}× the median of its last runs on this machine): ${shown.join(", ")}${rows.length > 5 ? ` and ${rows.length - 5} more` : ""}`;
}

/**
 * After a run: its answer times against this machine's history, then into it. Only a summary written at or after
 * `since` (the run's start). Returns the slower rows; never throws — a run's result stays its own.
 */
export function keepAnswerTimes(root = process.cwd(), { since = 0 } = {}) {
  if (process.env.AQA_SPOILED_RUN) return [];
  const file = path.join(root, "reports", "run-summary.json");
  let summary;
  try {
    if (fs.statSync(file).mtimeMs < since) return [];
    summary = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  const rows = summary.answerTimes ?? [];
  if (!rows.length) return [];
  const historyFile = path.join(root, HISTORY);
  let runs = [];
  try {
    runs = JSON.parse(fs.readFileSync(historyFile, "utf8")).runs ?? [];
  } catch {
    runs = [];
  }
  const slower = slowerThanUsual(runs, rows);
  try {
    const at = summary.startedAt ?? new Date().toISOString();
    const next = [...runs.filter((run) => run.at !== at), { at, answers: Object.fromEntries(rows.map(({ where, median: value }) => [where, value])) }].slice(-KEEP);
    fs.mkdirSync(path.dirname(historyFile), { recursive: true });
    fs.writeFileSync(historyFile, `${JSON.stringify({ version: 1, runs: next }, null, 2)}\n`);
    fs.writeFileSync(file, JSON.stringify({ ...summary, slowerThanUsual: slower }, null, 2));
    const line = slowerLine(slower);
    const markdown = path.join(root, "reports", "run-summary.md");
    if (line) {
      console.log(`\n${line}`);
      if (fs.existsSync(markdown)) fs.appendFileSync(markdown, `\n${line}\n`);
    }
  } catch {
    // The history is a hint: a file that cannot be written leaves the run as it was.
  }
  return slower;
}
