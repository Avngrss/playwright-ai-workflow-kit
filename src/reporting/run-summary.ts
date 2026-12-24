import fs from "node:fs";
import path from "node:path";
import type { TestCase, TestResult, TestStep } from "@playwright/test/reporter";
import vocabulary from "../../scripts/report/causes.json";
import { VERDICTS, type Explained, type Verdict } from "./failure-cause";
import type { WhatChanged } from "./what-changed";
import { ANSWER_TIMEOUT_MS, SLOW_ANSWER_MS } from "../setup/request-capture";

/** One test of the run as the summary reads it: how it ended and, when it failed, what that means. */
export interface RunEntry {
  test: TestCase;
  outcome: ReturnType<TestCase["outcome"]>;
  explained?: Explained;
  /** What to check by hand, as the report says it. */
  checkByHand?: string;
  step?: string;
  ticket?: string;
  /** The locator an "element not found" failure missed, as Playwright names it. */
  locator?: string;
  /** The feature plan the test implements (product-change.ts `planOf`). */
  plan?: string;
  /** The app the test belongs to (its project's platform). */
  app?: string;
  /** The dialog open on the page at the failure: its name, "" without one (product-change.ts `openDialog`). */
  dialog?: string;
  /** What moved under it since its app's last green run (what-changed.ts). */
  changed?: WhatChanged;
  /** Its registered undo failed — its data may be left on the stand. */
  leftover: boolean;
}

/** The product's merges one app had since its last green run (reports/product-since.json `keyed[]`). */
export interface ProductMerge {
  key: string;
  subject: string;
  count: number;
  latest: string;
  /** The paths it touched, relative to the product source's folder. */
  paths: string[];
}

/** reports/product-since.json — what scripts/run-tests.mjs found before a regression run (scripts/pack/contracts.md §Product since). */
export interface ProductSince {
  apps: Record<
    string,
    {
      since: string;
      sinceGreen: boolean;
      sources: Array<{ name: string; repo: string; folder: string | null; ref: string; sha: string }>;
      keyed: ProductMerge[];
      unkeyed: Array<{ date: string; subject: string; paths: string[] }>;
      /** The build the stand serves, read from its address (scripts/pack/contracts.md §Product since). */
      stand?: { built?: string; from?: string; error?: string; repo?: string; after?: Array<{ keys: string[] }> };
    }
  >;
}

/**
 * A fact that the product changed under a red test, beside the merges: a dialog open while it waited for an answer —
 * a step the product added (a new confirmation). The merges alone never make one: they are context (`mergedNearby`).
 */
export interface ProductHint {
  tickets: string[];
  how: "dialog";
  dialog?: string;
}

/** One test as reports/run-summary.json keeps it — what the agent and a second pass read back. */
export interface SummaryTest {
  /** The runner's id of the test — the same in every run. */
  id: string;
  title: string;
  file: string;
  line: number;
  /** The project it ran in ("ui:shop", "firefox:shop") — the second pass runs it there, not in every browser. */
  project?: string;
  plan?: string;
  app?: string;
  dialog?: string;
  changed?: WhatChanged;
  outcome: RunEntry["outcome"];
  verdict?: string;
  cause?: string;
  step?: string;
  ticket?: string;
  checkByHand?: string;
  note?: string;
  /** "element not found": the locator it missed. */
  locator?: string;
  /** "passed on its second pass", "failed again on its second pass" or "no second pass — <why>". */
  secondPass?: string;
  /** A fact that the product changed under it (holdToProduct). */
  productChange?: ProductHint;
  /** The merges since the last green run near the test — named by its plan (the latest it names first), then touching its area: where to start looking, never a verdict. */
  mergedNearby?: string[];
  /** The product's merges were read and none touched the test's feature. */
  productQuiet?: boolean;
}

/** Tests an "element not found" failure of one locator turned red — one locator to heal, not n bugs. */
export interface SameLocator {
  locator: string;
  /** Each as `<spec>:<line>` from the test home. */
  tests: string[];
}

/** A request the server answered later than SLOW_ANSWER_MS in the run: how often, the longest in seconds. */
export interface SlowAnswer {
  where: string;
  times: number;
  longest: number;
}

/** A request's answers in the run (xhr and fetch of a page, its ids folded): how many, their median in ms. */
export interface AnswerTime {
  where: string;
  answers: number;
  median: number;
}

/** The run as data — reports/run-summary.json. */
export interface SummaryData {
  startedAt: string;
  finishedAt?: string;
  counts: { total: number; passed: number; needLook: number; knownBugs: number; unstable: number; skipped: number; slow: number; looksFixed: number };
  /** Every test that failed or passed only on a retry or alone, and every known bug whose test passed ("Known bug looks fixed" — green, counted as passed). */
  tests: SummaryTest[];
  /** Failed for the stand alone and passed alone on the second pass (scripts/run-tests.mjs): the stand was slow. */
  slow: SummaryTest[];
  /** The server's answers later than SLOW_ANSWER_MS (the page fixture's "slow-answers"), by request: how often, the longest in seconds. */
  slowAnswers?: SlowAnswer[];
  /** Every answer's time by request (the page fixture's "answer-times"), sorted by request: core keeps their history. */
  answerTimes?: AnswerTime[];
  /** Accounts this machine has no credentials for: "<who> needs <names> in .env … — <n> tests not run", one line each. */
  accounts?: string[];
  /** The plans of the tests the product changed under — a refresh each: /plan <plan> — <what changed>. */
  stalePlans: string[];
  leftovers: string[];
  /** Locators two or more tests missed ("element not found"), each with its tests. */
  sameLocator: SameLocator[];
  /** The product's merges since the last green run, per app — a regression run through scripts/run-tests.mjs only. */
  product?: ProductSince["apps"];
  /** The line to give the agent, by the tests that need a look: one or two → "heal the red tests: <spec>:<line> …", more → "triage the run <link>". */
  next?: string;
  /** The same choice as data: none needs a look → null. */
  nextPath: "heal" | "triage" | null;
  /** Written by scripts/run-tests.mjs into its copy of the first pass: the ids it runs again. */
  secondPass?: string[];
}

const PRODUCT_CHANGED: Verdict = "Not a bug — the product changed: refresh the plan";
/** A known bug whose test passed: green and counted as passed — listed apart, for its ticket's retest. */
const isLooksFixed = (test: Pick<SummaryTest, "cause">): boolean => test.cause === "known bug looks fixed";
const STAND: Verdict = "Not a bug — the stand or its data";
const NOT_FOUND = "element not found";

// The second pass (scripts/run-tests.mjs — core's causes.json `secondPass`, read here too): a red test a second try can
// tell apart runs again at the end, alone — never the smoke, at most `secondPassMax` tests. Passed alone: the
// stand's causes → "the stand was slow"; a check's → unstable. The other causes get none, each for its reason.
type Vocabulary = { causes: Array<{ label: string; verdict: string; secondPass?: boolean }>; secondPassMax?: number };
const CAUSES = (vocabulary as Vocabulary).causes;
const RERUN_CAUSES = new Set(CAUSES.filter((cause) => cause.secondPass).map(({ label }) => label));
const STAND_CAUSES = new Set(CAUSES.filter((cause) => cause.secondPass && cause.verdict === STAND).map(({ label }) => label));
const SECOND_PASS_MAX = (vocabulary as Vocabulary).secondPassMax ?? 20;
const NOT_RERUN: Record<string, string> = {
  "setting missing": "a rerun has the same settings",
  "stand data": "a rerun finds the same data",
  "sign-in or access": "a sign-in tried again counts toward a lock",
  "server error": "a 5xx is the server's answer: a retest by hand decides",
  cleanup: "its checks ran, only its cleanup failed",
};
const PASSED_AGAIN = "passed on its second pass";
const SIGN_IN = "sign-in or access";

/** The words a test skipped for missing credentials starts with (the auth fixture's skip) — the summary groups them by account. */
export const NO_CREDENTIALS = "No credentials on this machine:";

const fromHome = (home: string, file: string): string => path.relative(home, path.resolve(home, file)).split(path.sep).join("/");

/** What the first pass can say of a red test: no second pass and why — or, run by the runner, none yet (its second pass rewrites it). */
function firstPassWord(test: SummaryTest, home: string, runner: boolean): string | undefined {
  if (test.outcome !== "unexpected" || !test.cause) return undefined;
  if (NOT_RERUN[test.cause]) return `no second pass — ${NOT_RERUN[test.cause]}`;
  if (!RERUN_CAUSES.has(test.cause)) return undefined;
  if (fromHome(home, test.file).startsWith("tests/smoke/")) return "no second pass — the smoke never runs again: a dead stand stops the run";
  return runner ? "no second pass — the run stopped before it" : "no second pass — run without npm run (scripts/run-tests.mjs gives one)";
}

/** Where this run can be found again: the CI job's page, or — on a machine — this test home's last run. */
function runLink(): string {
  const env = process.env;
  if (env.CI_JOB_URL) return env.CI_JOB_URL;
  if (env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) return `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  return "reports/run-summary.json";
}

/**
 * The one thing to do after a run that needs a look, by how many tests need it: one or two → heal them
 * by name (/heal <spec>:<line> …); three or more → triage the run, every failure by its verdict first.
 */
function nextStep(look: SummaryTest[], home: string): Pick<SummaryData, "next" | "nextPath"> {
  if (!look.length) return { next: undefined, nextPath: null };
  // A setting the run lacks comes first: no test needs fixing until it is set.
  if (look.some(({ cause }) => cause === "setting missing")) {
    return { next: "Next — set what the failures name as empty (.env on a machine, the CI's variables in CI), then run again: no test needs fixing", nextPath: null };
  }
  const tell = "Next — tell the agent in this test home:";
  // Only known bugs that passed: nothing is red — the agent retests their tickets and closes the rows.
  if (look.every(isLooksFixed)) return { next: `${tell} retest the fixed known bugs: ${look.map(({ file, line }) => `${fromHome(home, file)}:${line}`).join(" ")}`, nextPath: "heal" };
  if (look.length >= 3) return { next: `${tell} triage the run ${runLink()}`, nextPath: "triage" };
  return { next: `${tell} heal the red tests: ${look.map(({ file, line }) => `${fromHome(home, file)}:${line}`).join(" ")}`, nextPath: "heal" };
}

/** The "element not found" failures by the locator they missed, in the order first met. */
function byLocator(tests: SummaryTest[]): Map<string, SummaryTest[]> {
  const missed = new Map<string, SummaryTest[]>();
  for (const test of tests) if (test.cause === NOT_FOUND && test.locator) missed.set(test.locator, [...(missed.get(test.locator) ?? []), test]);
  return missed;
}

/** The locators two or more of these tests missed, each with its tests. */
function sameLocatorOf(tests: SummaryTest[], home: string): SameLocator[] {
  return [...byLocator(tests)]
    .filter(([, missed]) => missed.length > 1)
    .map(([locator, missed]) => ({ locator, tests: missed.map(({ file, line }) => `${fromHome(home, file)}:${line}`) }));
}

// ---- Holding a red test to the product's merges -------------------------------------------------------------

/** Causes a change of the product can be behind; the others name their own reason (a known bug, the stand's data, a sign-in, a cleanup, a setting, the test's own code). */
const CHANGE_CAN_EXPLAIN = new Set(["API changed", "screen changed", "stand unavailable", "out of time", "element not found", "request did not match", "answer did not match", "check did not match", "server error", "screenshot differs"]);
/** Waiting for an answer or out of time: an open dialog then points at a step the product added (a new confirmation). */
const WAITING = new Set(["stand unavailable", "out of time"]);
/** Words of folders and files too common to tie a test to a part of the product. */
const COMMON_WORDS = new Set(
  "and the with for from page pages list app apps common shared test tests spec component components src index service services helper helpers hook hooks data contract contracts factory factories resource resources localization type types model models view views core module modules style styles util utils content dialog dialogs form forms item items main base layout layouts store state config settings".split(" "),
);

/** The words of a path's folders and file name: "OrderHistoryPanel/ReturnForm.tsx" → order, history, panel, return. */
export function wordsOfPath(file: string): Set<string> {
  return new Set(
    file
      .replace(/\.[a-z]+$/i, "")
      .split(/[\\/]/)
      .flatMap((segment) => segment.replace(/([a-z\d])([A-Z])/g, "$1 $2").split(/[\s_.-]+/))
      .map((word) => word.toLowerCase().replace(/(?<=\w{3})s$/, ""))
      .filter((word) => word.length >= 4 && !COMMON_WORDS.has(word)),
  );
}

/** The words of the folders a test lives in below its app — its area and feature (tests/<layer>/<app>/<area>/<feature>/…). */
function featureWords(home: string, file: string): Set<string> {
  const [root, , , ...rest] = fromHome(home, file).split("/");
  return root === "tests" && rest.length > 1 ? wordsOfPath(rest.slice(0, -1).join("/")) : new Set();
}

/** The tickets a plan names, the one named last first: its change log grows at the end, so the latest work leads. */
function planTickets(home: string, plan?: string): string[] {
  if (!plan) return [];
  try {
    return [...new Set((fs.readFileSync(path.join(home, plan), "utf8").match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? []).reverse())];
  } catch {
    return [];
  }
}

/**
 * A red test held to its app's merges since the last green run. Nearby: the merged tickets its plan names (the latest
 * it names first), then those that touched the product where its area or feature lives — three at most, context only.
 * A fact of a change: a dialog open while it waited for an answer. Nothing merged near it → quiet. A cause with its
 * own reason (the stand's data, a sign-in, a known bug…) gets none: no merges are named near it.
 */
export function holdToProduct(test: Pick<SummaryTest, "outcome" | "cause" | "app" | "plan" | "file" | "dialog">, product: SummaryData["product"], home: string): Pick<SummaryTest, "productChange" | "mergedNearby" | "productQuiet"> {
  if (test.outcome !== "unexpected" || !test.cause || !CHANGE_CAN_EXPLAIN.has(test.cause)) return {};
  const merges = test.app ? product?.[test.app] : undefined;
  const merged = new Set(merges?.keyed.map(({ key }) => key) ?? []);
  const byPlan = planTickets(home, test.plan).filter((key) => merged.has(key));
  const words = featureWords(home, test.file);
  const byArea = (merges?.keyed ?? []).filter(({ paths }) => paths.some((each) => [...wordsOfPath(each)].some((word) => words.has(word)))).map(({ key }) => key);
  const nearby = [...new Set([...byPlan, ...byArea])].slice(0, 3);
  const found = nearby.length ? { mergedNearby: nearby } : merges ? { productQuiet: true } : {};
  if (test.dialog !== undefined && test.dialog !== null && WAITING.has(test.cause)) return { ...found, productChange: { tickets: nearby, how: "dialog", dialog: test.dialog } };
  return found;
}

/** Folders that hold every part of a product alike — they say nothing of where a merge went. */
const SHARED_FOLDERS = new Set(["src", "app", "apps", "lib", "components", "common", "shared", "core", "helpers", "utils", "hooks", "services", "resources", "assets", "styles"]);

/** Where a merge touched the product, in a word: its most common first folder that is not a shared one ("Orders" of src/components/Orders/…). */
export function areaOf(paths: string[]): string {
  const tops = paths
    .filter((each) => !/(^|\/)(__tests__|tests?|[^/]*\.Tests?)\//i.test(each))
    .map((each) => each.split("/").slice(0, -1).find((segment) => !SHARED_FOLDERS.has(segment.toLowerCase()) && !segment.includes(".")))
    .filter((top): top is string => !!top);
  const counted = new Map<string, number>();
  for (const top of tops) counted.set(top, (counted.get(top) ?? 0) + 1);
  return [...counted].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** An app's merges in a line: "SHOP-1 Orders · SHOP-2 Wishlist · 2 without a ticket" (ten at most, then "+N"). */
export function mergesLine(merges: ProductSince["apps"][string]): string {
  const all = [...merges.keyed.map(({ key, paths }) => [key, areaOf(paths)].filter(Boolean).join(" ")), ...(merges.unkeyed.length ? [`${merges.unkeyed.length} without a ticket`] : [])];
  const shown = all.length > 10 ? [...all.slice(0, 10), `+${all.length - 10}`] : all;
  return shown.length ? shown.join(" · ") : "no changes";
}

/** Since when the merges are counted: "since the last green run (<date>)" or "since <date> (no green run kept yet)". */
export const mergesSinceWords = (merges: ProductSince["apps"][string]): string =>
  merges.sinceGreen ? `since the last green run (${merges.since})` : `since ${merges.since} (no green run kept yet)`;

/** The stand's build when merges are missing from it: "Stand built <time> — not on it: SHOP-12, SHOP-14"; else nothing. */
export function standLine(merges: ProductSince["apps"][string], app?: string): string | undefined {
  const { built, after = [] } = merges.stand ?? {};
  if (!built || !after.length) return undefined;
  const keys = [...new Set(after.flatMap(({ keys }) => keys))];
  const shown = keys.length > 10 ? [...keys.slice(0, 10), `+${keys.length - 10}`].join(", ") : keys.join(", ");
  return `Stand${app ? ` ${app}` : ""} built ${built} — not on it: ${shown || `${after.length} merge${after.length === 1 ? "" : "s"} without a ticket`}`;
}

/** The product's ref an app was read at: "main a1b2c3d", several sources each with its name. */
export function productRef(merges: ProductSince["apps"][string]): string {
  const sources = merges.sources ?? [];
  const at = ({ ref, sha }: { ref: string; sha: string }) => `${ref.replace(/^origin\//, "")} ${sha}`;
  return sources.length === 1 ? at(sources[0]) : sources.map((source) => `${source.name} ${at(source)}`).join(", ");
}

// ---- The summary --------------------------------------------------------------------------------------------

const testOf = ({ test, outcome, explained, checkByHand, step, ticket, plan, locator, app, dialog, changed }: RunEntry): SummaryTest => ({
  id: test.id,
  title: test.title,
  file: test.location.file,
  line: test.location.line,
  project: test.parent.project()?.name,
  plan,
  app,
  dialog,
  changed,
  outcome,
  verdict: explained?.verdict,
  cause: explained?.cause,
  step,
  ticket,
  checkByHand,
  note: explained?.note,
  locator: explained?.cause === NOT_FOUND ? locator : undefined,
});

/** The counts, the product's hints, the plans to refresh, the locators several tests missed and the next line. */
function completed(data: Pick<SummaryData, "startedAt" | "tests" | "slow" | "leftovers" | "product" | "slowAnswers" | "answerTimes" | "accounts">, total: number, skipped: number, home: string, now = new Date()): SummaryData {
  const tests = data.tests.map((test) => ({ ...test, productChange: undefined, mergedNearby: undefined, productQuiet: undefined, ...holdToProduct(test, data.product, home) }));
  const looksFixed = tests.filter(isLooksFixed);
  const failed = tests.filter((test) => test.outcome !== "flaky" && !isLooksFixed(test));
  const knownBugs = failed.filter(({ cause }) => cause === "known bug").length;
  const needLook = failed.length - knownBugs;
  const unstable = tests.length - failed.length - looksFixed.length;
  const passed = total - failed.length - unstable - skipped - data.slow.length;
  const stalePlans = [...new Set(failed.flatMap(({ verdict, plan, productChange }) => ((verdict === PRODUCT_CHANGED || productChange) && plan ? [plan] : [])))];
  // A test that passed on a retry or alone is listed, not sent to the agent: healed only if it repeats.
  // A known bug that passed goes to the agent too: its ticket is retested (alone → "retest the fixed known bugs").
  const look = tests.filter(({ outcome, cause }) => outcome !== "flaky" && cause !== "known bug");
  return {
    ...data,
    tests,
    finishedAt: now.toISOString(),
    counts: { total, passed, needLook, knownBugs, unstable, skipped, slow: data.slow.length, looksFixed: looksFixed.length },
    stalePlans,
    sameLocator: sameLocatorOf(failed, home),
    ...nextStep(look, home),
  };
}

/** The slow answers of the run's tests, by request, the slowest first (request-capture's SLOW_ANSWER_MS). */
export function slowAnswerRows(entries: RunEntry[]): SlowAnswer[] {
  const rows = new Map<string, SlowAnswer>();
  for (const { test } of entries) {
    const notes = [...test.annotations, ...test.results.flatMap((result) => result.annotations ?? [])].filter(({ type }) => type === "slow-answers");
    for (const line of new Set(notes.flatMap(({ description }) => (description ?? "").split("\n")))) {
      const found = /^(.+) — ([\d.]+) s$/.exec(line.trim());
      if (!found) continue;
      const row = rows.get(found[1]) ?? { where: found[1], times: 0, longest: 0 };
      row.times += 1;
      row.longest = Math.max(row.longest, Number(found[2]));
      rows.set(found[1], row);
    }
  }
  return [...rows.values()].sort((a, b) => b.longest - a.longest);
}

/** Every answer's time of the run's tests, by request: how many and their median (ms, the lower middle's mean floored). */
export function answerTimeRows(entries: RunEntry[]): AnswerTime[] {
  const times = new Map<string, number[]>();
  for (const { test } of entries) {
    const notes = [...test.annotations, ...test.results.flatMap((result) => result.annotations ?? [])].filter(({ type }) => type === "answer-times");
    for (const { description } of notes) {
      let found: Record<string, number[]> = {};
      try {
        found = JSON.parse(description ?? "{}");
      } catch {
        continue;
      }
      for (const [where, each] of Object.entries(found)) times.set(where, [...(times.get(where) ?? []), ...each.filter((value) => typeof value === "number")]);
    }
  }
  return [...times]
    .filter(([, each]) => each.length)
    .map(([where, each]) => {
      const sorted = [...each].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return { where, answers: sorted.length, median: sorted.length % 2 ? sorted[middle] : Math.floor((sorted[middle - 1] + sorted[middle]) / 2) };
    })
    .sort((a, b) => (a.where < b.where ? -1 : a.where > b.where ? 1 : 0));
}

/** Rows of two passes as one: a request's times added up, its longest kept. */
const joinedRows = (rows: SlowAnswer[]): SlowAnswer[] =>
  [
    ...rows
      .reduce((all, row) => {
        const seen = all.get(row.where);
        return all.set(row.where, seen ? { where: row.where, times: seen.times + row.times, longest: Math.max(seen.longest, row.longest) } : row);
      }, new Map<string, SlowAnswer>())
      .values(),
  ].sort((a, b) => b.longest - a.longest);

/** One line under the summary: the stand's slow answers — the tests waited them out, the stand's slowness stays in sight. */
export function slowAnswersLine(rows: SummaryData["slowAnswers"]): string | undefined {
  if (!rows?.length) return undefined;
  const shown = rows.slice(0, 5).map(({ where, times, longest }) => `${where} (${times > 1 ? `${times}×, up to ` : ""}${longest} s)`);
  return `🐢 Slow answers, over ${SLOW_ANSWER_MS / 1000} s (a test waits up to ${ANSWER_TIMEOUT_MS / 1000} s): ${shown.join(", ")}${rows.length > 5 ? ` and ${rows.length - 5} more` : ""}`;
}

const cut = (title: string, max = 70): string => (title.length > max ? `${title.slice(0, max - 1)}…` : title);
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

/** What happened, in a few words: the cause, the step, "failed twice" after a second pass. */
function happened({ cause, step, secondPass }: Pick<SummaryTest, "cause" | "step" | "secondPass">): string {
  if (!cause) return "";
  const again = secondPass?.startsWith("failed again") ? "failed twice" : undefined;
  return [step ? `${cause} — step "${step}"` : cause, again].filter(Boolean).join(" · ");
}

/** Likely why and what to do, for a test that needs attention. */
function reading(test: SummaryTest, data: SummaryData): [string, string] {
  const plan = test.plan ? `refresh feature plan ${test.plan}` : "refresh the feature's plan";
  const hint = test.productChange;
  if (hint) {
    const dialog = `a dialog${hint.dialog ? ` "${hint.dialog}"` : ""} was open while it waited`;
    const tickets = hint.tickets.length ? `: ${hint.tickets.join(", ")}` : "";
    return [`the product probably changed${tickets} (${dialog})`, `look at the dialog${hint.tickets.length ? " and the ticket" : ""}, then ${plan}`];
  }
  const [why, todo] = verdictReading(test, data, plan);
  const nearby = test.mergedNearby?.length && !test.changed?.product && !test.changed?.test;
  return [nearby ? `${why} · merged nearby: ${test.mergedNearby?.join(", ")}` : why, todo];
}

function verdictReading(test: SummaryTest, data: SummaryData, plan: string): [string, string] {
  const since = test.app ? data.product?.[test.app]?.since : undefined;
  switch (test.verdict) {
    case "Known bug came back — reopen the ticket":
      return [`known bug came back after it looked fixed${test.ticket ? `: ${test.ticket}` : ""}`, "repeat the step by hand: fails → reopen the ticket (or file the bug)"];
    case "Known bug looks fixed — retest the ticket":
      return [`known bug looks fixed${test.ticket ? `: ${test.ticket}` : ""}`, "run it once more — green twice: npm run known-bugs -- close"];
    case "The stand runs an older build — redeploy, then rerun": {
      const older = test.changed?.standOlder;
      return [`the stand's build (${older?.built ?? "older"}) lacks ${older?.tickets?.join(", ") ?? "the change"}`, "redeploy the stand, then rerun"];
    }
    case "The test changed since it last passed — check the test first": {
      const change = test.changed?.test;
      return [`the test changed: ${change?.local ? "uncommitted here" : (change?.commit ?? "since the last green run")}`, "check that change first (the agent: heal)"];
    }
    case "The product changed here — its ticket decides: a bug or intended": {
      const change = test.changed?.product;
      return [`the product changed here: ${change?.ticket ?? change?.commit ?? "a commit"} (${change?.repo ?? "the product"})`, `read ${change?.ticket ?? "the commit"}: intended → ${plan}; not → a bug`];
    }
    case "No change found where it failed — a bug, or the stand's data or deploy":
      return [`no change found where it failed since ${since ?? "the last green run"}`, "repeat it by hand: the same → a bug; as the case expects → the stand's data"];
    case "Not explained by the run — the agent decides":
      return [`not explained by the run${test.productQuiet && since ? ` — nothing merged near it since ${since}` : ""}`, "ask the agent (heal / triage)"];
    case PRODUCT_CHANGED:
      return ["the product changed", plan];
    case STAND:
      if (test.cause === "stand data") return ["the stand's data", "fix the data on the stand (Allure says what)"];
      if (test.cause === "setting missing") return ["a setting is empty", "set it (.env on a machine, the CI's variables in CI)"];
      if (test.cause === "sign-in or access") return ["the sign-in or the account's rights", "sign in once by hand as the test's account (Allure says how)"];
      if (test.cause === "cleanup") return ["only its cleanup failed", "npm run data:sweep"];
      return ["the stand", "rerun later"];
    case "Not a bug — the test needs fixing":
      if (test.cause === "screenshot without a baseline") return ["no approved baseline yet", "approve it or fix the screen (Allure says how)"];
      return [test.cause === "test code" ? "the test's own code" : "a new or changed test", "heal the test"];
    default:
      return [test.verdict ?? "", "Allure says what to check"];
  }
}

const ORDER = (test: SummaryTest): number => (test.productChange ? VERDICTS.indexOf(PRODUCT_CHANGED) : VERDICTS.indexOf((test.verdict ?? "") as Verdict));

/** The tests skipped for an account this machine has no credentials for, one line per account (the auth fixture's skip). */
function accountLines(entries: RunEntry[]): string[] {
  const reasons = new Map<string, number>();
  for (const { test, outcome } of entries) {
    if (outcome !== "skipped") continue;
    const annotations = [...test.annotations, ...(test.results.at(-1)?.annotations ?? [])];
    const reason = annotations.find(({ type, description }) => type === "skip" && description?.startsWith(NO_CREDENTIALS))?.description;
    if (reason) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  return [...reasons].map(([reason, count]) => `${reason.slice(NO_CREDENTIALS.length).trim()} — ${count} test${count === 1 ? "" : "s"} not run`);
}

/**
 * The tests to list as rows: those that missed one locator as one row naming it; three or more red tests of one app
 * stopped at sign-in as one row (one account, one fix); the others one each.
 */
function rowsOf(tests: SummaryTest[]): Array<SummaryTest & { members?: SummaryTest[]; grouped?: boolean }> {
  const missedBy = byLocator(tests);
  const signIn = new Map<string, SummaryTest[]>();
  for (const test of tests) if (test.cause === SIGN_IN && test.outcome === "unexpected") signIn.set(test.app ?? "", [...(signIn.get(test.app ?? "") ?? []), test]);
  const rows: Array<SummaryTest & { members?: SummaryTest[]; grouped?: boolean }> = [];
  for (const test of tests) {
    const missed = test.locator ? (missedBy.get(test.locator) ?? []) : [];
    const stopped = test.cause === SIGN_IN && test.outcome === "unexpected" ? (signIn.get(test.app ?? "") ?? []) : [];
    if (stopped.length >= 3) {
      const titles = stopped.slice(0, 3).map(({ title }) => cut(title, 40)).join(", ");
      if (stopped[0] === test) rows.push({ ...test, title: `${stopped.length} tests${test.app ? ` of ${test.app}` : ""} stopped at sign-in — ${titles}${stopped.length > 3 ? ", …" : ""}`, grouped: true });
    } else if (missed.length < 2) rows.push(test);
    else if (missed[0] === test) rows.push({ ...test, title: `${missed.length} tests miss the same locator ${test.locator}`, step: undefined, members: missed });
  }
  return rows;
}

/**
 * A known bug's line in "⏸ Waiting on people": a filed ticket waits for its fix; a bug not filed and a question say
 * what they wait for and how long, in a few words — the question itself stays in specs/known-bugs.md and the report:
 * "question: <text> — to the analyst — unanswered for 3 days" → "question to the analyst — unanswered for 3 days";
 * "… for 0 days" → "… since today".
 */
export function waitingLine(ticket?: string): string {
  if (!ticket) return "known bug";
  if (!/^bug not filed| — unanswered/.test(ticket)) return `${ticket} — waiting for the fix`;
  const parts = ticket.split(" — ");
  const age = parts.at(-1) ?? "";
  const short = /^question:/i.test(ticket) ? ["question", parts.slice(1, -1).find((part) => /^to\b/i.test(part))].filter(Boolean).join(" ") + ` — ${age}` : ticket;
  return short.replace(/ for 0 days$/, " since today");
}

/**
 * A known bug's line in "⏸ Waiting on people" after the run: every known bug's test ran again, so failing at its step
 * is the retest's answer — the bug still shows. A question waits for its answer only.
 */
export function retestedLine(ticket?: string): string {
  if (!ticket) return "known bug — retested: still fails at its step";
  if (/^question\b/i.test(ticket)) return waitingLine(ticket);
  if (/^bug not filed/.test(ticket)) return `retested: still fails at its step — ${waitingLine(ticket)}`;
  return `${ticket} — retested: still fails at its step, waiting for the fix`;
}

/** The run's date and time as the summary's header says it: "03/12, 14:05". */
export const whenOf = (startedAt: string): string => new Date(startedAt).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * The run in a few lines, the same in the terminal and reports/run-summary.md — details stay in Allure. A header
 * (when · apps with the product's ref · how long), one line of counts — ✅ passed · ⏸ waiting on people · ❗ need
 * attention — and, for a run that looked at the product, its merges since the last green run. Then "❗ Needs attention":
 * one table row per test (what happened, likely why, what to do); "⏸ Waiting on people": one line per known bug.
 * All green → one line; the stand down → one line.
 */
/** The tests that passed on a retry after the stand's error, in one line: "〰 Passed after the stand failed once: 2 — A, B". */
export function hiccupsLine(tests: SummaryTest[]): string | undefined {
  if (!tests.length) return undefined;
  const titles = tests.slice(0, 3).map(({ title }) => cut(title));
  return `〰 Passed after the stand failed once (retried): ${tests.length} — ${titles.join(", ")}${tests.length > 3 ? ` +${tests.length - 3}` : ""}`;
}

export function rendered(data: SummaryData, home: string): { text: string; markdown: string } {
  const { counts } = data;
  const minutes = data.finishedAt ? Math.max(1, Math.round((Date.parse(data.finishedAt) - Date.parse(data.startedAt)) / 60_000)) : undefined;
  const apps = [...new Set([...data.tests, ...data.slow].map(({ app }) => app).filter(Boolean))] as string[];
  const product = data.product ?? {};
  const shownApps = Object.keys(product).length ? Object.keys(product) : apps;
  const head = [`Run ${whenOf(data.startedAt)}`, ...shownApps.map((app) => (product[app] ? `${app} (${productRef(product[app])})` : app)), minutes !== undefined ? `${minutes} min` : undefined]
    .filter(Boolean)
    .join(" · ");
  const lines: string[] = [];
  const done = () => ({ text: ["", ...lines.map((line) => line.replace(/^#+ /, ""))].join("\n"), markdown: `${lines.join("\n")}\n` });

  const failed = data.tests.filter((test) => test.outcome !== "flaky" && !isLooksFixed(test));
  // Known bugs whose test passed: green, one line each — the ticket to retest, the row to close.
  const fixed = data.tests.filter(isLooksFixed);
  const fixedLines = fixed.length
    ? ["", "## ✔ Looks fixed — retest the ticket", "", ...fixed.map((test) => `- ${cut(test.title)} — ${test.ticket ? `${waitingLine(test.ticket).replace(/ — waiting for the fix$/, "")}: ` : ""}passes now; retest the ticket, then close its row in specs/known-bugs.md`)]
    : [];
  // The stand down: its smoke failed for the stand (or the only account's sign-in) — nothing else ran.
  const deadSmoke = failed.find((test) => fromHome(home, test.file).startsWith("tests/smoke/") && (test.cause === "stand unavailable" || test.cause === "sign-in or access"));
  if (deadSmoke && counts.passed === 0) {
    const down = deadSmoke.cause === "stand unavailable";
    lines.push(`# ${head}`, "", `⛔ ${down ? "Stand unavailable" : "Sign-in failed"} — nothing else ran: ${cut(deadSmoke.title)} — ${happened(deadSmoke)}. ${down ? "Rerun later." : "Sign in once by hand as the test's account (Allure says how)."}`);
    return done();
  }

  const waiting = failed.filter(({ cause }) => cause === "known bug");
  // Passed on a retry after the stand's error (the only failures retried by default): the stand's hiccup, one line —
  // never "unstable", nothing to heal.
  const hiccups = data.tests.filter((test) => test.outcome === "flaky" && test.cause === "stand unavailable" && test.secondPass !== PASSED_AGAIN);
  const attention = [...failed.filter(({ cause }) => cause !== "known bug").sort((a, b) => ORDER(a) - ORDER(b)), ...data.tests.filter((test) => test.outcome === "flaky" && !hiccups.includes(test))];
  const needAttention = attention.length + data.leftovers.length;
  const slow = counts.slow ? ` (${counts.slow} only alone — the stand was slow)` : "";
  const shownPassed = counts.passed + counts.slow + hiccups.length;
  const hiccupLine = hiccupsLine(hiccups);
  const skipped = counts.skipped ? ` · ${counts.skipped} skipped` : "";
  // A role without credentials on this machine: its tests were skipped, never red — say whose and what to fill.
  const accounts = (data.accounts ?? []).map((line) => `🔑 ${line}`);

  if (!needAttention && !waiting.length) {
    lines.push(`# ${head} — ✅ all ${shownPassed} passed${slow}${skipped}`);
    if (accounts.length) lines.push("", ...accounts);
    if (hiccupLine) lines.push("", hiccupLine);
    const slowLine = slowAnswersLine(data.slowAnswers);
    if (slowLine) lines.push("", slowLine);
    lines.push(...fixedLines);
    if (data.next) lines.push("", data.next);
    return done();
  }

  lines.push(`# ${head}`, "");
  lines.push([`✅ ${shownPassed} passed${slow}`, waiting.length && `⏸ ${waiting.length} waiting on people`, needAttention && `❗ ${needAttention} need attention`].filter(Boolean).join(" · ") + skipped);
  for (const [app, merges] of Object.entries(product)) {
    const which = Object.keys(product).length > 1 ? app : undefined;
    lines.push(`Product${which ? ` ${which}` : ""} ${mergesSinceWords(merges)}: ${mergesLine(merges)}`);
    const stand = standLine(merges, which);
    if (stand) lines.push(stand);
  }
  lines.push(...accounts);
  if (hiccupLine) lines.push(hiccupLine);

  if (needAttention) {
    lines.push("", "## ❗ Needs attention", "", "| Test | What happened | Likely why | What to do |", "|---|---|---|---|");
    for (const test of rowsOf(attention)) {
      const flaky = test.outcome === "flaky";
      const [why, todo] = flaky ? [`unstable — passed ${test.secondPass === PASSED_AGAIN ? "alone on a second try" : "on a retry"}`, "heal it if it repeats"] : reading(test, data);
      const what = flaky ? `first try: ${happened(test) || "failed"}` : test.members ? `${NOT_FOUND} — ${test.members.map(({ file, line }) => `${fromHome(home, file)}:${line}`).join(", ")}` : happened(test);
      lines.push(`| ${cell(test.grouped ? test.title : cut(test.title))} | ${cell(what)} | ${cell(why)} | ${cell(todo)} |`);
    }
    for (const title of data.leftovers) lines.push(`| ${cell(cut(title))} | cleanup failed | data may be left on the stand | npm run data:sweep |`);
  }

  lines.push(...fixedLines);

  if (waiting.length) {
    lines.push("", "## ⏸ Waiting on people", "");
    for (const test of waiting) lines.push(`- ${cut(test.title)} — ${retestedLine(test.ticket)}`);
  }

  const slowLine = slowAnswersLine(data.slowAnswers);
  if (slowLine) lines.push("", slowLine);
  lines.push("");
  if (data.stalePlans.length) lines.push(`Plans to refresh: ${data.stalePlans.join(", ")}`);
  lines.push("Details and what to check by hand: npm run allure:open");
  if (data.next) lines.push(data.next);
  return done();
}

/**
 * The run's summary, from the reporter's entries: text for the terminal, Markdown and data for reports/.
 * `home` — the test home (paths in the next line); `runner` — run by scripts/run-tests.mjs, whose second
 * pass follows; `product` — the product's merges it read before a regression run; `now` — when it ended.
 */
export function runSummary(entries: RunEntry[], startedAt: Date, { home, runner, product, now }: { home: string; runner: boolean; product?: ProductSince; now?: Date }) {
  const data = completed(
    {
      startedAt: startedAt.toISOString(),
      tests: entries
        .filter(({ explained, outcome }) => explained || outcome === "flaky")
        .map(testOf)
        .map((test) => ({ ...test, secondPass: firstPassWord(test, home, runner) })),
      slow: [],
      leftovers: entries.filter(({ leftover }) => leftover).map(({ test }) => test.title),
      product: product?.apps,
      slowAnswers: slowAnswerRows(entries),
      answerTimes: answerTimeRows(entries),
      accounts: accountLines(entries),
    },
    entries.length,
    entries.filter(({ outcome }) => outcome === "skipped").length,
    home,
    now,
  );
  return { ...rendered(data, home), data };
}

/**
 * The run after its second pass (scripts/run-tests.mjs): the red tests it ran again alone, with one worker — passed
 * now, the stand's causes move to "the stand was slow" and a check's reads unstable ("passed alone"), neither red;
 * failed again, they keep the first pass's failure ("failed twice"). Each says which (`secondPass`), with the second
 * pass's cause when it differs; a test past `secondPassMax` says it was not run again.
 */
export function afterSecondPass(first: SummaryData, again: RunEntry[], home: string, product?: ProductSince, now?: Date) {
  const ranAgain = new Map(again.map((entry) => [entry.test.id, entry]));
  const rerun = new Set(first.secondPass ?? []);
  const word = (test: SummaryTest): SummaryTest => {
    if (test.outcome !== "unexpected") return test;
    if (!rerun.has(test.id)) {
      const past = rerun.size >= SECOND_PASS_MAX && RERUN_CAUSES.has(test.cause ?? "") && !fromHome(home, test.file).startsWith("tests/smoke/");
      return past ? { ...test, secondPass: `no second pass — only the first ${SECOND_PASS_MAX} red tests run again` } : test;
    }
    const entry = ranAgain.get(test.id);
    if (!entry || entry.outcome === "skipped") return { ...test, secondPass: "no second pass — the second pass did not run it (playwright-report/second-pass)" };
    if (entry.outcome === "expected" && !entry.explained) return { ...test, secondPass: PASSED_AGAIN };
    const cause = entry.explained?.cause;
    return { ...test, secondPass: `failed again on its second pass${cause && cause !== test.cause ? ` — ${cause}` : ""}` };
  };
  const words = first.tests.map(word);
  // Passed alone: for the stand's causes the stand was slow; for a check's, the test is unstable (order, shared data).
  const slow = words.filter(({ secondPass, cause }) => secondPass === PASSED_AGAIN && STAND_CAUSES.has(cause ?? ""));
  const tests = words.filter((test) => !slow.includes(test)).map((test) => (test.secondPass === PASSED_AGAIN ? { ...test, outcome: "flaky" as const } : test));
  const data = completed(
    {
      startedAt: first.startedAt,
      tests,
      slow: [...first.slow, ...slow],
      leftovers: [...new Set([...first.leftovers, ...again.filter(({ leftover }) => leftover).map(({ test }) => test.title)])],
      product: product?.apps ?? first.product,
      slowAnswers: joinedRows([...(first.slowAnswers ?? []), ...slowAnswerRows(again)]),
      // The first pass's: the second runs its tests alone, one at a time — not the run's usual load.
      answerTimes: first.answerTimes,
      accounts: first.accounts,
    },
    first.counts.total,
    first.counts.skipped,
    home,
    now,
  );
  return { ...rendered(data, home), data };
}

/**
 * One test in one project of the run, passes included — reports/run-summary.json `results[]`, what core reads instead
 * of the Allure results (scripts/pack/contracts.md §Run summary).
 */
export interface SummaryResult {
  id: string;
  /** From the test home, with forward slashes. */
  file: string;
  line: number;
  title: string;
  project: string | null;
  app: string | null;
  /** The folder under tests/: api, ui, e2e or smoke. */
  layer: string | null;
  /** firefox, webkit or mobile for another browser's project; null for the app's own. */
  browser: string | null;
  /** As the report shows it: a known bug still failing at its step is skipped (grey), a pass on a retry passed. */
  status: "passed" | "failed" | "skipped";
  /** False for a test the runner did not run: skipped with no reason (its app's stand smoke failed, the run was cut off). */
  ran: boolean;
  /** True when the test passed only on a retry: an earlier try failed (not as a known bug); `cause` is that try's. */
  passedOnRetry: boolean;
  /** Core's cause label (scripts/report/causes.json), for a failure, a known bug and a pass on a retry. */
  cause: string | null;
  /** The test's own steps that failed, outermost first. */
  failedSteps: string[];
  /** The innermost line of the test itself in the failure's stack (a helper's frames passed over). */
  frameLine: number | null;
  /** The failure as the report reads it ("<verdict>\nCause: …"), or a skip's reason. */
  message: string | null;
  /** When it ended. */
  at: string;
}

/**
 * An error outside any test — reports/run-summary.json `errors[]`: a spec that does not load (a syntax error), a failing
 * hook of the whole run. A spec that does not load runs no test, so its tests have no results[] row; this names it.
 */
export interface SummaryError {
  /** The file it points at, from the test home with forward slashes; null when it names none. */
  file: string | null;
  line: number | null;
  /** Its first line. */
  message: string;
}

/** What the reporter keeps of a test's last try for its `results[]` row; `frames` — its spec's lines in the failure's stack, innermost first. */
export type ResultFacts = Omit<SummaryResult, "frameLine"> & { frames: number[] };

const BROWSER_PROJECT = /^(firefox|webkit|mobile)(?::|$)/;
const STACK_FRAME = /([^\s()]+?\.[cm]?[jt]s):(\d+):\d+/g;

/** The test's own steps that failed, outermost first. */
function failedSteps(steps: TestStep[]): string[] {
  return steps.flatMap((step) => (step.error ? [...(step.category === "test.step" ? [step.title] : []), ...failedSteps(step.steps)] : []));
}

/** A test's last try as its results[] row will need it (the frame line is chosen at the run's end, against the test's span). */
export function resultFacts(test: TestCase, result: TestResult, home: string, failure?: { cause: string; message: string }, retriedAfter?: string): ResultFacts {
  const project = test.parent.project();
  const file = fromHome(home, test.location.file);
  const reasons = [...test.annotations, ...result.annotations].filter(({ type }) => type === "skip" || type === "fixme");
  const status: SummaryResult["status"] = failure
    ? failure.cause === "known bug"
      ? "skipped"
      : failure.cause === "known bug looks fixed"
        ? "passed"
        : "failed"
    : result.status === "passed"
      ? "passed"
      : result.status === "skipped" || result.status === "interrupted"
        ? "skipped"
        : "failed";
  const stacks = result.errors.map(({ stack }) => stack ?? "").join("\n");
  const frames = [...stacks.matchAll(STACK_FRAME)].filter(([, at]) => path.resolve(home, at) === path.resolve(test.location.file)).map(([, , line]) => Number(line));
  return {
    id: test.id,
    file,
    line: test.location.line,
    title: test.title,
    project: project?.name ?? null,
    app: (project?.metadata as { platform?: string } | undefined)?.platform ?? null,
    layer: /^tests\/([^/]+)\//.exec(file)?.[1] ?? null,
    browser: BROWSER_PROJECT.exec(project?.name ?? "")?.[1] ?? null,
    status,
    ran: status !== "skipped" || !!failure || (result.status === "skipped" && reasons.length > 0),
    passedOnRetry: !failure && status === "passed" && !!retriedAfter,
    cause: failure?.cause ?? (status === "passed" ? retriedAfter : undefined) ?? null,
    failedSteps: failedSteps(result.steps),
    message: failure?.message ?? reasons.map(({ description }) => description).find(Boolean) ?? null,
    at: new Date(result.startTime.getTime() + Math.max(0, result.duration)).toISOString(),
    frames,
  };
}

/**
 * The run's results[] rows: each test's innermost frame inside its own span (`endLineOf` — from the test list), or
 * the first at or after its line when the span is unknown. A second pass keeps the first pass's rows of the tests it
 * did not run again.
 */
export function summaryResults(facts: ResultFacts[], endLineOf: (file: string, line: number) => number | undefined, first: SummaryResult[] = []): SummaryResult[] {
  const rows = facts.map(({ frames, ...row }): SummaryResult => {
    const end = frames.length ? endLineOf(row.file, row.line) : undefined;
    return { ...row, frameLine: frames.find((line) => row.line <= line && line <= (end ?? Infinity)) ?? null };
  });
  const now = new Set(rows.map(({ id }) => id));
  return [...first.filter(({ id }) => !now.has(id)), ...rows];
}
