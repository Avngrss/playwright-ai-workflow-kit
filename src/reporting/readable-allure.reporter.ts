import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import AllureReporter from "allure-playwright";
import type { FullConfig, Suite, TestCase, TestError, TestResult, TestStep } from "@playwright/test/reporter";
import { safeLogger } from "../logging/safe-logger.helper";
import { rememberFixed, ticketUrl, waitingFor, type KnownBug } from "../setup/known-bugs";
import { defaultPlatform } from "../setup/platforms";
import { explainFailure, type Explained } from "./failure-cause";
import { contractFinding, openDialog, planOf, rewordedInProduct, screenFinding, type ContractFinding, type ScreenFinding } from "./product-change";
import { headline, maskSecrets, missedLocator, readableMessage, readableTrace } from "./readable-error";
import { reportLabels } from "./report-tree";
import {
  afterSecondPass,
  areaOf,
  holdToProduct,
  mergesLine,
  productRef,
  resultFacts,
  runSummary,
  summaryResults,
  type ProductSince,
  type ResultFacts,
  type RunEntry,
  type SummaryData,
  type SummaryError,
  type SummaryResult,
} from "./run-summary";
import { whatChangedOf, type WhatChanged } from "./what-changed";

/** What the test's run left about its failure (pages.fixture.ts) and what the test says about itself. */
interface Context {
  pageAtFailure?: string;
  background?: string;
  newTab?: string;
  sessionEnded?: string;
  appMessages?: string;
  step?: string;
  caseId?: string;
  knownBug?: KnownBug;
  passed: boolean;
  unproven: boolean;
  /** What the product's own contract and page say about the failure (product-change.ts). */
  contract?: ContractFinding;
  screen?: ScreenFinding;
  /** What moved under the test since its app's last green run — a run that looked at the product only (what-changed.ts). */
  changed?: WhatChanged;
}

/** The test list's part the reporter reads (scripts/pack/contracts.md §Test list). */
type TestList = { files: Array<{ file: string; tests: Array<{ line: number; endLine: number }> }> };

const fileKey = (file: string): string => (process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file));
let uncommitted: Set<string> | undefined;

/**
 * Files not committed yet — new or changed. A spec among them has not been green on the stand as it is
 * now (failure-cause.ts reads its failure that way). Read from git once, at the first failure; no git or
 * no commit yet → none, and every failure reads as usual.
 */
function uncommittedFiles(): Set<string> {
  if (uncommitted) return uncommitted;
  uncommitted = new Set();
  try {
    const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean);
    const [root] = git("rev-parse", "--show-toplevel");
    for (const file of [...git("diff", "--name-only", "HEAD"), ...git("ls-files", "--others", "--exclude-standard", "--full-name")]) {
      uncommitted.add(fileKey(path.join(root, file)));
    }
  } catch {
    // Not a git checkout (an archive, an image without git): nothing is marked new.
  }
  return uncommitted;
}

const listed = (title: string, lines: string): string => `${title}:\n${lines.split("\n").slice(0, 5).map((line) => `- ${line}`).join("\n")}`;

/**
 * The failure as a reader needs it: its verdict first (is it a bug, who acts) and its cause, then what
 * failed — the cleaned message, the page, what went wrong in the background — and what to check by
 * hand last (failure-cause.ts).
 */
function readable(error: TestError, context: Context): { error: TestError; explained: Explained; checkByHand: string } {
  const stack = readableTrace(error.stack, error.snippet);
  // A stand-data failure (expectStandData) says itself what to check by hand.
  const [details, ownCheck] = readableMessage(error.message ?? error.value ?? "").split(/\nCheck by hand:\s*/);
  const bug = context.knownBug;
  const explained = explainFailure({
    message: details,
    passed: context.passed,
    knownBug: bug && { ticket: bug.ticket, step: bug.step, kind: bug.kind ?? "filed", since: bug.since, cameBack: bug.cameBack },
    step: context.step,
    caseId: context.caseId,
    page: context.pageAtFailure,
    ownFrame: stack?.split("\n").find((line) => line.startsWith("at ")),
    background: context.background,
    sessionEnded: !!context.sessionEnded,
    unproven: context.unproven,
    contract: context.contract,
    screen: context.screen,
    changed: context.changed,
  });
  const checkByHand = explained.cause === "stand data" && ownCheck ? ownCheck : explained.checkByHand;
  const cause = explained.cause.startsWith("known bug") && bug ? `${explained.cause} ${bug.ticket}` : explained.cause;

  const parts = [`${explained.verdict}\nCause: ${cause}`];
  if (explained.note) parts.push(explained.note);
  parts.push(details);
  if (context.pageAtFailure) parts.push(`Page: ${maskSecrets(context.pageAtFailure)}`);
  if (context.appMessages) parts.push(listed("Messages the app showed during the test", context.appMessages));
  if (context.newTab) parts.push(context.newTab);
  if (context.sessionEnded) parts.push(context.sessionEnded);
  if (context.background) parts.push(listed("Background errors during the test", context.background));
  parts.push(`Check by hand: ${checkByHand}`);
  return { error: { ...error, message: parts.join("\n\n"), stack }, explained, checkByHand };
}

/** Whether the product changed rather than broke: its contract and its page at the failure (product-change.ts). */
async function productChange(error: TestError, app: string, result: TestResult): Promise<Pick<Context, "contract" | "screen">> {
  const message = readableMessage(error.message ?? "");
  const errorContext = result.attachments.find(({ name }) => name === "error-context")?.path;
  return { contract: await contractFinding(app, message), screen: screenFinding(message, errorContext) ?? rewordedInProduct(message, app) };
}

/** reports/product-since.json as AQA_PRODUCT_SINCE names it — only a run that looked at the product (test:regression). */
function productSince(): ProductSince | undefined {
  const file = process.env.AQA_PRODUCT_SINCE;
  try {
    return file ? (JSON.parse(fs.readFileSync(file, "utf8")) as ProductSince) : undefined;
  } catch {
    return undefined;
  }
}

/** The line a failure's report gets under its cause from the product's merges: a dialog seen while waiting, the merges near it, or none there. */
function productLine(near: ReturnType<typeof holdToProduct>, since?: string): string | undefined {
  if (near.productChange) {
    const tickets = near.productChange.tickets.length ? `: ${near.productChange.tickets.join(", ")}` : "";
    return `The product probably changed${tickets} — a dialog${near.productChange.dialog ? ` "${near.productChange.dialog}"` : ""} was open while the test waited.`;
  }
  if (near.mergedNearby) return `Merged nearby since ${since ?? "the last green run"}: ${near.mergedNearby.join(", ")} — where to start looking, not the verdict.`;
  if (near.productQuiet && since) return `Nothing merged near this test since ${since}.`;
  return undefined;
}

/** The innermost test step that failed, as titled. */
function failedStep(steps: TestStep[]): string | undefined {
  const failed = [...steps].reverse().find((step) => step.error);
  if (!failed) return undefined;
  return failedStep(failed.steps) ?? (failed.category === "test.step" ? failed.title : undefined);
}

// Annotations this suite turns into report data itself (severity → a label, see report-tree.ts;
// page-at-failure, app-messages, new-tab and background-errors → the error text, the last three also
// attachments; known-bug and fail → the verdict and a link; slow-answers → an attachment and the run summary's
// "Slow answers"). allure-playwright would show each as a
// "type: value" step.
const OWN_ANNOTATIONS = new Set(["severity", "page-at-failure", "app-messages", "new-tab", "session-ended", "background-errors", "known-bug", "fail", "slow-answers", "answer-times"]);
// Labels allure-playwright adds to every test; they describe the tooling and the machine, not the product.
const TOOLING_LABELS = new Set(["language", "framework", "package", "titlePath", "host", "thread"]);

type AllureStep = { name: string; status?: string; steps?: AllureStep[]; attachments?: unknown[] };

// allure-playwright puts what runs in fixtures and hooks under a "Before Hooks" / "After Hooks" step —
// tooling words around the test's own steps. The reader gets those steps in their place instead: the
// fixtures' `Setup: …` first, `Cleanup: …` last; the wrapper's attachments go to the test. A wrapper
// that failed with no step of its own showing it stays, named in the suite's words.
const HOOK_WRAPPERS: Record<string, string> = { "Before Hooks": "Setup", "After Hooks": "Cleanup" };

function withoutHookWrappers(steps: AllureStep[], attachments: unknown[]): AllureStep[] {
  return steps.flatMap((step) => {
    const plain = HOOK_WRAPPERS[step.name];
    if (!plain) return [step];
    const inner = step.steps ?? [];
    const shownInside = inner.some((child) => child.status && child.status !== "passed");
    if (step.status && step.status !== "passed" && !shownInside) return [{ ...step, name: plain }];
    attachments.push(...(step.attachments ?? []));
    return inner;
  });
}

type AllureResult = {
  status?: string;
  labels: Array<{ name: string; value: string }>;
  links?: Array<{ url: string; name?: string; type?: string }>;
  steps?: AllureStep[];
  attachments?: unknown[];
  statusDetails?: Record<string, unknown>;
  description?: string;
};
// allure-playwright keeps its runtime private and adds the last labels right before writing a
// result, so the filter wraps the write. A missing field (another version) just leaves them in.
type AllureRuntime = { updateTest(uuid: string, update: (result: AllureResult) => void): void; writeTest(uuid: string): void };
type AllureInternals = { allureRuntime?: AllureRuntime; allureResultsUuids?: Map<string, string> };

/** How a result shows in the report: three colours — passed, failed, known bug (grey) — and its cause. */
interface Shown {
  status?: "failed" | "skipped";
  cause?: string;
  /** A known bug that passed: green, its "looks fixed" text as the description and a tag. */
  looksFixed?: string;
  flaky?: boolean;
  links?: Array<{ url: string; name: string }>;
}

/**
 * allure-playwright with a readable report: a failure opens with its verdict and cause and ends with
 * what to check by hand — a path the app's contract no longer lists, or a text the page now shows
 * reworded, reads as the product changed (product-change.ts); only three colours (a failure is red
 * whatever broke, a known bug still failing on its step is grey, a known bug that passes green with a "looks fixed"
 * tag); the failed step shows only its first
 * line; neither the suite's own annotations, tooling labels nor "Before/After Hooks" wrappers appear;
 * every test gets its place in the tree and its severity (report-tree.ts) — also one that failed before
 * its body ran. The run ends with its summary (run-summary.ts) in the terminal and in
 * reports/run-summary.md|json, closed by the line to give the agent (core keeps each test's last result from its
 * results[]: scripts/report/last-results.mjs). Other reporters (list, Playwright
 * HTML, trace) keep the full raw data for debugging.
 */
export default class ReadableAllureReporter extends AllureReporter {
  private readonly startedAt = new Date();
  private readonly treeLabels = new Map<string, Array<{ name: string; value: string }>>();
  private readonly shown = new Map<string, Shown>();
  private readonly tests = new Map<string, TestCase>();
  /** Each test's last failure, explained — a passing retry keeps the first try's. */
  private readonly failures = new Map<string, Omit<RunEntry, "test" | "outcome" | "leftover">>();
  /** Each test's last try as its results[] row needs it (run-summary.ts resultFacts). */
  private readonly facts = new Map<string, ResultFacts>();
  /** Tests whose registered undo failed (the cleanup fixture) — their data may be left on the stand. */
  private readonly leftovers = new Set<string>();
  /** The known bugs whose test passed in this run — kept in state/known-bugs-fixed.json at the run's end. */
  private readonly fixedNow: KnownBug[] = [];
  /** Errors outside any test, each with the file it points at — a spec that does not load leaves one and runs no test. */
  private readonly outside: SummaryError[] = [];
  /**
   * Test ends still reading what they need (a 404 asks the app's contract whether the path still exists): Playwright
   * does not wait for them, so the run's end does — a test ending last is never left out of the report.
   */
  private readonly ending = new Set<Promise<void>>();
  /** The test home — where its config lives, whatever folder the run was started from. */
  private home = process.cwd();

  onConfigure(config: FullConfig): void {
    super.onConfigure(config);
    if (config.configFile) this.home = path.dirname(config.configFile);
  }

  /** An error outside any test — a spec that does not load runs no test, so the run summary names it (`errors[]`). */
  onError(error?: TestError): void {
    super.onError();
    if (!error) return;
    const file = error.location?.file;
    this.outside.push({ file: file ? path.relative(this.home, file).split(path.sep).join("/") : null, line: error.location?.line ?? null, message: headline(error.message ?? error.value ?? "") });
  }

  onBegin(suite: Suite): void {
    super.onBegin(suite);
    const runtime = (this as unknown as AllureInternals).allureRuntime;
    if (!runtime?.writeTest) return;
    const write = runtime.writeTest.bind(runtime);
    runtime.writeTest = (uuid) => {
      const own = this.treeLabels.get(uuid) ?? [];
      const shown = this.shown.get(uuid) ?? {};
      this.treeLabels.delete(uuid);
      this.shown.delete(uuid);
      runtime.updateTest(uuid, (result) => {
        // Own labels replace allure-playwright's of the same name; tags are added to the test's own.
        const replaced = new Set(own.map((label) => label.name).filter((name) => name !== "tag"));
        result.labels = [...result.labels.filter((label) => !TOOLING_LABELS.has(label.name) && !replaced.has(label.name)), ...own];
        if (shown.cause) result.labels.push({ name: "cause", value: shown.cause });
        if (shown.looksFixed) {
          result.labels.push({ name: "tag", value: "looks fixed" });
          result.description = shown.looksFixed;
        }
        if (shown.status) result.status = shown.status;
        if (shown.flaky) result.statusDetails = { ...result.statusDetails, flaky: true };
        if (shown.links?.length) result.links = [...(result.links ?? []), ...shown.links.map((link) => ({ ...link, type: "issue" }))];
        if (result.steps) {
          result.attachments ??= [];
          result.steps = withoutHookWrappers(result.steps, result.attachments);
        }
      });
      write(uuid);
    };
  }

  onTestBegin(test: TestCase, result?: TestResult): void {
    const all = [...test.annotations];
    test.annotations.splice(0, all.length, ...all.filter((annotation) => !OWN_ANNOTATIONS.has(annotation.type)));
    try {
      // allure-playwright up to 3.13 takes the test alone, from 3.14 its result too: both get what they read.
      (super.onTestBegin as (test: TestCase, result?: TestResult) => void).call(this, test, result);
    } finally {
      test.annotations.splice(0, test.annotations.length, ...all);
    }
  }

  onStepEnd(test: TestCase, result: TestResult, step: TestStep): void {
    const raw = step.error;
    // The step object is the reporter's map key, so it is patched for this call only, not copied.
    if (raw) step.error = { ...raw, message: headline(raw.message ?? ""), stack: undefined };
    try {
      super.onStepEnd(test, result, step);
    } finally {
      step.error = raw;
    }
  }

  async onTestEnd(test: TestCase, result: TestResult): Promise<void> {
    const ended = this.endTest(test, result);
    this.ending.add(ended);
    try {
      await ended;
    } finally {
      this.ending.delete(ended);
    }
  }

  private async endTest(test: TestCase, result: TestResult): Promise<void> {
    this.tests.set(test.id, test);
    const note = (type: string) => result.annotations.find((annotation) => annotation.type === type)?.description;
    const knownBug: KnownBug | undefined = note("known-bug") ? JSON.parse(note("known-bug") as string) : undefined;
    const passed = result.status === "passed";
    // A test timeout comes as two errors — "ran out of time" and the action it was stuck on; Allure
    // shows only the first, so the second is folded into it. A known bug that passes brings no error.
    const [first, ...rest] = result.errors;
    const error: TestError | undefined =
      knownBug && passed
        ? { message: `The test passed, though ${knownBug.ticket} made it fail at step "${knownBug.step}".` }
        : first && rest.length
          ? { ...first, message: [first, ...rest].map((each) => readableMessage(each.message ?? "")).join("\n\n") }
          : first;
    const platform = (test.parent.project()?.metadata as { platform?: string } | undefined)?.platform;
    const app = platform ?? defaultPlatform();
    const plan = planOf(test.location.file, this.home);
    const changed = error && !passed ? await productChange(error, app, result) : {};
    // What moved under it since the last green run — searched by what the failure names (its readable text, the locator it waited for).
    const raw = result.errors.map((each) => each.message ?? "").join("\n");
    const moved = error && !passed ? await whatChangedOf({ home: this.home, app, file: test.location.file, plan, readable: readableMessage(error.message ?? ""), raw }) : undefined;
    const context: Context = {
      ...changed,
      changed: moved,
      pageAtFailure: note("page-at-failure"),
      background: note("background-errors"),
      newTab: note("new-tab"),
      sessionEnded: note("session-ended"),
      appMessages: note("app-messages"),
      step: failedStep(result.steps),
      caseId: /^((?:[A-Z][A-Z0-9]*-[A-Z]*|(?!S\d)[A-Z]+)\d+) · /.exec(test.title)?.[1],
      knownBug,
      passed,
      unproven: Boolean(error && !passed) && uncommittedFiles().has(fileKey(test.location.file)),
    };
    const failure = error && (!passed || knownBug) ? readable(error, context) : undefined;
    // A known bug that passes is green: the run is not failed for it — the report tags it, the summary asks for the retest.
    const looksFixed = knownBug && passed ? failure?.error.message : undefined;
    if (knownBug && passed) this.fixedNow.push(knownBug);
    const links: Array<{ url: string; name: string }> = knownBug?.url ? [{ url: knownBug.url, name: knownBug.ticket }] : [];
    if (failure) {
      const { explained, checkByHand } = failure;
      // The locator an "element not found" missed — the run summary names it once for every test that missed it.
      const locator = explained.cause === "element not found" ? missedLocator(result.errors.map((each) => each.message ?? "").join("\n")) : undefined;
      const errorContext = result.attachments.find(({ name }) => name === "error-context")?.path;
      const entry = { explained, checkByHand, step: context.step, ticket: knownBug && waitingFor({ ...knownBug, kind: knownBug.kind ?? "filed" }), plan, locator, app, dialog: passed ? undefined : openDialog(errorContext), changed: moved };
      this.failures.set(test.id, entry);
      // The commit that changed what it checks, linked to its ticket (the tracker's address from specs/known-bugs.md).
      const changedBy = moved?.product?.ticket;
      const changedUrl = changedBy ? ticketUrl(changedBy) : undefined;
      if (changedBy && changedUrl) links.push({ url: changedUrl, name: `${changedBy} — changed what it checks` });
      // Without a change found under it (the test or the product where it failed): the product's merges near it, under its cause — context, each a link.
      const product = passed || moved?.product || moved?.test ? undefined : this.product();
      if (product) {
        const near = holdToProduct({ ...entry, outcome: "unexpected", cause: explained.cause, file: test.location.file }, product.apps, this.home);
        const line = productLine(near, product.apps[app]?.since);
        if (line) failure.error = { ...failure.error, message: (failure.error.message ?? "").replace(/^(.*\nCause: [^\n]*)/, `$1\n${line}`) };
        for (const ticket of near.productChange?.tickets ?? near.mergedNearby ?? []) {
          const url = ticketUrl(ticket);
          if (url) links.push({ url, name: `${ticket} — merged nearby` });
        }
      }
    }
    if (note("cleanup-failed")) this.leftovers.add(test.id);
    // A pass on a retry keeps the earlier try's cause: last-results must still show the test failed (flaky stays visible).
    const earlier = !failure && result.status === "passed" && result.retry > 0 ? this.failures.get(test.id) : undefined;
    const retriedAfter = earlier?.explained && earlier.explained.cause !== "known bug" ? earlier.explained.cause : undefined;
    this.facts.set(test.id, resultFacts(test, result, this.home, failure && { cause: failure.explained.cause, message: failure.error.message ?? "" }, retriedAfter));

    const uuid = (this as unknown as AllureInternals).allureResultsUuids?.get(test.id);
    if (uuid) {
      this.treeLabels.set(uuid, reportLabels(test.location.file, test.annotations, test.tags, platform, test.title));
      this.shown.set(uuid, {
        status: failure && !looksFixed ? (failure.explained.cause === "known bug" ? "skipped" : "failed") : undefined,
        cause: failure?.explained.cause,
        looksFixed,
        flaky: passed && result.retry > 0 && !knownBug,
        links,
      });
    }
    const errors = failure && !looksFixed ? [failure.error] : [];
    await super.onTestEnd(test, { ...result, errors, error: errors[0] });
  }

  /**
   * The run's summary — or, on the second pass scripts/run-tests.mjs runs for the stand's failures
   * (AQA_SECOND_PASS names its copy of the first pass's summary), the first pass's with this one's results.
   * AQA_RUNNER — the run came through scripts/run-tests.mjs, so a second pass follows for the stand's failures.
   */
  private summaryOf(entries: RunEntry[]) {
    const firstPass = process.env.AQA_SECOND_PASS;
    const product = this.product();
    if (firstPass && fs.existsSync(firstPass)) {
      const first = JSON.parse(fs.readFileSync(firstPass, "utf8")) as SummaryData & { results?: SummaryResult[]; errors?: SummaryError[] };
      return { ...afterSecondPass(first, entries, this.home, product), firstResults: first.results ?? [], firstErrors: first.errors ?? [] };
    }
    return { ...runSummary(entries, this.startedAt, { home: this.home, runner: !!process.env.AQA_RUNNER, product }), firstResults: [], firstErrors: [] };
  }

  private productRead = false;
  private productCache?: ProductSince;

  /** The product's merges this run looked at (AQA_PRODUCT_SINCE) — read once. */
  private product(): ProductSince | undefined {
    if (!this.productRead) [this.productCache, this.productRead] = [productSince(), true];
    return this.productCache;
  }

  /**
   * The product on the report's front page (Allure's Environment): per app its ref and the merges since the last green
   * run — one short row per ticket. Only a run that looked at the product (test:regression).
   */
  private writeEnvironment(): void {
    const apps = this.product()?.apps;
    if (!apps || !Object.keys(apps).length) return;
    const several = Object.keys(apps).length > 1;
    // Java properties: a space, a colon or an equals sign in a key is escaped; values keep theirs.
    const key = (words: string) => words.replace(/([ :=])/g, "\\$1");
    const lines = Object.entries(apps).flatMap(([app, merges]) => {
      const tickets = merges.keyed.map(({ key: ticket, paths }) => `${key(several ? `${app} ${ticket}` : ticket)}=${areaOf(paths) || "merged"}`);
      const count = merges.keyed.length + merges.unkeyed.length ? `${merges.keyed.length} tickets${merges.unkeyed.length ? ` + ${merges.unkeyed.length}` : ""}` : "no changes";
      return [
        `${key(`Product${several ? ` ${app}` : ""}`)}=${productRef(merges)}`,
        `${key(`Merged since${several ? ` (${app})` : ""}`)}=${merges.since}${merges.sinceGreen ? " (green)" : ""} · ${count}`,
        ...(tickets.length > 12 ? [...tickets.slice(0, 12), `${key("More")}=+${tickets.length - 12}: ${mergesLine(merges)}`] : tickets),
      ];
    });
    const results = path.join(this.home, "reports", "allure", "results");
    fs.mkdirSync(results, { recursive: true });
    fs.writeFileSync(path.join(results, "environment.properties"), `${lines.join("\n")}\n`);
  }

  /**
   * Where each failed test's call ends, from the test list of its spec (the pack's lister, scripts/pack/) — so its frame
   * line is its own, not a helper's below it. The list unread, a frame at or after the test's line counts.
   */
  private async endLines(facts: ResultFacts[]): Promise<(file: string, line: number) => number | undefined> {
    const files = [...new Set(facts.filter(({ frames }) => frames.length).map(({ file }) => file))];
    const ends = new Map<string, number>();
    if (files.length) {
      try {
        const where = pathToFileURL(path.join(this.home, "scripts", "pack", "index.mjs")).href;
        const { loadPack } = (await import(where)) as { loadPack: (root: string) => Promise<{ listTests: (options: { files: string[] }) => TestList }> };
        const list = (await loadPack(this.home)).listTests({ files });
        for (const entry of list.files) for (const test of entry.tests) ends.set(`${entry.file}:${test.line}`, test.endLine);
      } catch {
        // No pack or a spec it cannot read: the frame at or after the test's line.
      }
    }
    return (file, line) => ends.get(`${file}:${line}`);
  }

  async onEnd(): Promise<void> {
    await Promise.allSettled([...this.ending]);
    await super.onEnd();
    const entries: RunEntry[] = [...this.tests.values()].map((test) => ({
      test,
      outcome: test.outcome(),
      leftover: this.leftovers.has(test.id),
      ...(this.failures.get(test.id) ?? {}),
    }));
    const summary = this.summaryOf(entries);
    this.writeEnvironment();
    rememberFixed(this.fixedNow);
    const facts = [...this.facts.values()];
    const results = summaryResults(facts, await this.endLines(facts), summary.firstResults);
    const reports = path.join(this.home, "reports");
    fs.mkdirSync(reports, { recursive: true });
    fs.writeFileSync(path.join(reports, "run-summary.md"), maskSecrets(summary.markdown));
    fs.writeFileSync(path.join(reports, "run-summary.json"), maskSecrets(JSON.stringify({ version: 1, ...summary.data, results, errors: [...summary.firstErrors, ...this.outside] }, null, 2)));
    // A first pass the runner's second pass follows (a red test it runs again): the second pass sums the run up, once.
    const secondFollows = !!process.env.AQA_RUNNER && !process.env.AQA_SECOND_PASS && summary.data.tests.some(({ secondPass }) => secondPass === "no second pass — the run stopped before it");
    if (entries.length && !secondFollows) safeLogger.info(summary.text);

    // A test marked with a known bug counts its failure as expected — when something else failed it,
    // the run still fails: Playwright lets a reporter's onEnd set the run's status. A known bug that passed is green.
    const failedOtherwise = entries.some(({ outcome, explained }) => outcome === "expected" && explained && explained.cause !== "known bug" && explained.cause !== "known bug looks fixed");
    if (failedOtherwise) return { status: "failed" } as unknown as void;
  }
}
