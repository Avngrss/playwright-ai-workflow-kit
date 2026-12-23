import vocabulary from "../../scripts/report/causes.json";
import type { ContractFinding, ScreenFinding } from "./product-change";
import type { WhatChanged } from "./what-changed";

/**
 * Every failure gets a verdict (is it a bug, and who acts), its likely cause and what to check by hand,
 * read from where and how it failed. A cause gives its verdict (scripts/report/causes.json); what moved under
 * the test since its app's last green run (what-changed.ts) overrides it — the test changed, the product changed
 * where it failed, no change found there (scripts/pack/contracts.md §Verdicts). The verdict is a hint for the first
 * look, never the answer: whether a change was intended, its ticket decides. The same words reach the report (its
 * first line and its Categories tab, scripts/report/report-categories.mjs) and the run's summary.
 */

/** Core's causes (scripts/report/causes.json, their labels): the words a failure's cause is told in. */
export type Cause =
  | "setting missing"
  | "API changed"
  | "screen changed"
  | "known bug came back"
  | "known bug looks fixed"
  | "known bug"
  | "stand data"
  | "sign-in or access"
  | "stand unavailable"
  | "server error"
  | "cleanup"
  | "test code"
  | "screenshot without a baseline"
  | "screenshot differs"
  | "out of time"
  | "element not found"
  | "request did not match"
  | "answer did not match"
  | "check did not match";

/** The verdicts, in the order the report and the summary list them — who acts first (core's scripts/report/causes.json). */
export const VERDICTS = vocabulary.verdicts as unknown as readonly [
  "Known bug came back — reopen the ticket",
  "Known bug looks fixed — retest the ticket",
  "The stand runs an older build — redeploy, then rerun",
  "The test changed since it last passed — check the test first",
  "The product changed here — its ticket decides: a bug or intended",
  "No change found where it failed — a bug, or the stand's data or deploy",
  "Not explained by the run — the agent decides",
  "Not a bug — the product changed: refresh the plan",
  "Not a bug — the stand or its data",
  "Not a bug — the test needs fixing",
  "Known bug — waiting for the fix",
];
export type Verdict = (typeof VERDICTS)[number];

/** Each cause's verdict, as core's scripts/report/causes.json gives it. */
const VERDICT_OF = Object.fromEntries(vocabulary.causes.map(({ label, verdict }) => [label, verdict])) as Record<Cause, Verdict>;
/** What moved under the test may override a cause's verdict (causes.json `moved`): a check, a wait, a product-side cause. */
const MOVED_OF = Object.fromEntries(vocabulary.causes.map((cause) => [cause.label, "moved" in cause ? cause.moved : undefined])) as Record<Cause, "check" | "wait" | "product" | undefined>;
const MOVED = vocabulary.movedVerdicts as { standOlder: Verdict; test: Verdict; product: Verdict; nothingFound: Verdict };

/** A known bug a test is marked with (specs/known-bugs.md): its ticket and the step it fails at. */
export interface KnownBugMark {
  ticket: string;
  step: string;
  /** What it waits for: a filed ticket's fix (the default), the user's yes to file the bug, an answer. */
  kind?: "filed" | "not filed" | "question";
  since?: string;
  /** Its test passed in an earlier run on this machine: failing at its step again, the bug came back. */
  cameBack?: boolean;
}

/** What the reporter knows about one failure. */
export interface FailureFacts {
  /** The readable message (readable-error.ts). */
  message: string;
  /** The test passed — explained only as a known bug that no longer fails: green, "looks fixed". */
  passed: boolean;
  knownBug?: KnownBugMark;
  /** The innermost step that failed, as titled. */
  step?: string;
  /** The manual case the test automates: "TC-101" from "TC-101 · …". */
  caseId?: string;
  page?: string;
  /** The first line of the test's own code in the stack. */
  ownFrame?: string;
  background?: string;
  sessionEnded: boolean;
  /** The test's spec is not committed yet (new or changed): it has not been green on the stand as it is now. */
  unproven?: boolean;
  /** A request answered 404/405, read against the app's contract (product-change.ts). */
  contract?: ContractFinding;
  /** The page showed, reworded, the text the test looked for (product-change.ts). */
  screen?: ScreenFinding;
  /** What moved under the test since its app's last green run — a run that looked at the product only (what-changed.ts). */
  changed?: WhatChanged;
}

export interface Explained {
  verdict: Verdict;
  cause: Cause;
  checkByHand: string;
  /** A line a reader needs besides the cause — a known bug that is not what failed this time, what the API's contract or the page says. */
  note?: string;
}

interface Rule {
  cause: Cause;
  matches: (facts: FailureFacts) => boolean;
  checkByHand: (facts: FailureFacts) => string;
}

/**
 * The failure's own words, before a matcher's comparison: a status a check's compared values hold (a rule's list saying
 * "answered 503") is the case's data, not how the stand answered.
 */
const headlineOf = (message: string): string => message.split(/\n\s*(?:expect\(received\)|Expected:|- Expected\b|Received:)/)[0];

const lineOf = (message: string, label: string): string | undefined =>
  message.split("\n").find((line) => line.startsWith(`${label}:`));

function stepOf({ step, caseId }: FailureFacts): string {
  if (!step) return "the test's last step";
  return caseId ? `step "${step}" of ${caseId}` : `step "${step}"`;
}

function whereTo({ page, message }: FailureFacts): string {
  const request = lineOf(message, "Request")?.replace(/^Request:\s*/, "");
  const opened = page && page !== "about:blank" ? page : undefined;
  return opened ?? request ?? "the app";
}

const REFRESH = "Not a retest: the feature's plan needs a refresh — the run summary's last line says what to tell the agent.";

const UNSET = /\b([A-Z][A-Z0-9_]*) is not set in \.env\b/;

const RULES: Rule[] = [
  // Before anything: a setting the run lacks (an app's address) — nothing ran against the app, nothing to retest.
  {
    cause: "setting missing",
    matches: ({ message }) => UNSET.test(message),
    checkByHand: ({ message }) =>
      `Nothing ran against the app: ${UNSET.exec(message)?.[1] ?? "its address"} is empty. On a machine — set it in .env (npm run env:prepare lists what is empty); in CI — a variable of that name (GitHub: Settings → Secrets and variables → Actions, and the workflow's env: block; GitLab: CI/CD variables).`,
  },
  // Then: a fact from the product's own contract or page outweighs how the failure reads — under a test
  // that has been green only: a new or changed one (unproven) cannot see the product change under it.
  {
    cause: "API changed",
    matches: ({ contract, unproven }) => !!contract && !contract.listed && !unproven,
    checkByHand: ({ contract }) =>
      `The API's contract (${contract?.docs}) no longer lists ${contract?.path}${contract?.similar ? ` — likely moved to ${contract.similar}` : " and nothing like it — removed? Ask the team"}. ${REFRESH}`,
  },
  {
    cause: "screen changed",
    matches: ({ screen, unproven }) => !!screen && !unproven,
    checkByHand: ({ screen }) =>
      `The page shows "${screen?.shown}" where the test looks for "${screen?.expected}"${screen?.commit ? ` — the product's source changed it in ${screen.commit}` : ""}. ${REFRESH}`,
  },
  {
    cause: "API changed",
    matches: ({ message, unproven }) => /a field the tests read is missing or retyped/.test(message) && !unproven,
    checkByHand: () =>
      `The answer lost a field the tests read, or holds it as another type (the message names it): npm run api:types, then npm run typecheck names every place. ${REFRESH}`,
  },
  {
    cause: "stand data",
    // The helper's words, or the older "(stand data, see the plan)" — never a check that only names its data.
    matches: ({ message }) => /^Stand data:|stand data, see the plan/m.test(message),
    checkByHand: () =>
      "Find on the stand what the message names (the plan's Data line says where it comes from). Gone or changed → restore it or change the lookup; still there → the lookup is wrong.",
  },
  // Two navigations at once — a page opened while the app still moved elsewhere (a sign-out, a sign-in, a save that
  // opens a page): the test's timing, before any sign-in or stand reading of the same message.
  {
    cause: "test code",
    matches: ({ message }) => /is interrupted by another navigation/i.test(message),
    checkByHand: () =>
      "Not the stand: two navigations raced — the test went to a page while the app was still moving to another (a sign-out, a sign-in, a save that opens a page). Make the step wait for where the first one lands (its page or a sign of it), then go on.",
  },
  {
    cause: "sign-in or access",
    matches: ({ message, sessionEnded }) =>
      sessionEnded ||
      // The browser's sign-in, the API's own (a login request, a token endpoint), a paused account, a map line to fix.
      /did not get signed in|was not signed in by|got no token from the token endpoint|not tried again — repeated wrong passwords|not tried again with the same login and password|login or password is wrong|left the sign-in form|"signed in when:" does not match|did not accept the session|Login step .* found nothing|has no rights for it|answered 40[13]\b/.test(headlineOf(message)),
    checkByHand: () =>
      "Sign in once by hand as this test's account in a fresh browser — never retry a failing password: each wrong one counts toward a lock. Signed in but refused (403) → compare the account's rights with the case's role.",
  },
  {
    cause: "stand unavailable",
    matches: ({ message }) =>
      /Could not reach|No answer within|The page did not open|net::ERR_|answered 50[234]\b|waiting for event "(response|request)"/.test(headlineOf(message)),
    checkByHand: (facts) =>
      `Open ${whereTo(facts)} in a browser. It does not load → the stand is down or deploying: rerun later. It loads → rerun the test; failing again only here points at the test's wait.`,
  },
  {
    cause: "server error",
    matches: ({ message, background }) => /answered 5\d\d\b/.test(headlineOf(message)) || /^Server 5\d\d/m.test(background ?? ""),
    checkByHand: (facts) =>
      `Repeat ${stepOf(facts)} by hand and watch for an error. A server error (5xx) on a valid request is a bug — give the developers the request and the time of the run for the server log.`,
  },
  {
    cause: "cleanup",
    matches: ({ step }) => /^Cleanup\b/.test(step ?? ""),
    checkByHand: () =>
      "The test's own data may be left on the stand: npm run data:sweep removes AQA leftovers, or remove it by hand. Then look at why the removal failed.",
  },
  {
    cause: "test code",
    matches: ({ message }) =>
      /^(TypeError|ReferenceError|RangeError|SyntaxError)\b|Cannot read propert(y|ies) of (undefined|null)|is not a function|is not defined/m.test(message),
    checkByHand: ({ ownFrame }) =>
      `Nothing in the app: the test's own code failed${ownFrame ? ` (${ownFrame})` : ""}. Often a lookup came back empty without saying so — make it a stand-data check (expectStandData), or fix the test.`,
  },
  // A screenshot checkpoint (@visual): no approved baseline yet, or the screen looks different from it.
  {
    cause: "screenshot without a baseline",
    matches: ({ message }) => /A snapshot doesn't exist at/.test(message),
    checkByHand: () =>
      "The screenshot has no approved baseline yet (on this OS). Look at the actual image in the report: right → approve it (/implement <plan> Layer: visual · Approve baseline: yes; in CI, which runs Linux — GitHub: Actions → the workflow → Run workflow, baselines: missing; GitLab: the manual test:visual-baselines job); wrong → the screen or its masks.",
  },
  {
    cause: "screenshot differs",
    matches: ({ message }) => /pixels \(ratio [\d.]+ of all image pixels\) are different|Expected an image \d+px by \d+px, received/.test(message),
    checkByHand: (facts) =>
      `Compare the expected, actual and diff images of ${stepOf(facts)} in the report. An intended change of the screen → approve the new baseline (Layer: visual · Approve baseline: yes); otherwise the screen broke — a bug.`,
  },
  // Before "element not found": a test out of time also reports what it was still waiting for.
  {
    cause: "out of time",
    matches: ({ message }) => /ran out of time/.test(message),
    checkByHand: (facts) =>
      `The test ran out of time in ${stepOf(facts)}. Open the page by hand: slow there too → the stand; fast → the test waits for a sign that never comes.`,
  },
  {
    cause: "element not found",
    matches: ({ message }) =>
      /Could not .* the element|The element did not appear|not found on the page|strict mode violation|resolved to \d+ elements/.test(message),
    checkByHand: (facts) => {
      const element = lineOf(facts.message, "Element")?.replace(/^Element:\s*/, "") ?? "the element the step looks for";
      return `Open ${whereTo(facts)}: is ${element} there? Under another name or in another place → the test's locator needs updating. Not there → the screen changed: a bug, or a changed requirement — check the ticket.`;
    },
  },
  // The page sent other data than the case expects (the form's request, a period's query) — the front
  // end's part, told apart from the server's answer.
  {
    cause: "request did not match",
    matches: ({ message }) => /^The request the action sent —/m.test(message),
    checkByHand: (facts) => {
      const request = /The request the action sent — (\S+ \S+)/.exec(facts.message)?.[1] ?? "the request the action sends";
      return `Repeat ${stepOf(facts)} by hand with the browser's developer tools open (Network) and look at what the page sent in ${request}. It holds what the case expects → the test's expectation or data is wrong; it does not → the screen sends the wrong data: a front-end bug — give the developers the request and the time of the run.`;
    },
  },
  // After the sign-in, unavailable and 5xx rules: those answers keep their own causes. What is left is
  // the server answering the action with another status or other data than the case expects.
  {
    cause: "answer did not match",
    matches: ({ message }) => /^The server's answer to the action —|The page's request \S+ answered/m.test(message),
    checkByHand: (facts) => {
      const endpoint = /(?:The server's answer to the action — (?:[A-Z]+ )?|The page's request )(\S+)/.exec(facts.message)?.[1] ?? "the request the action sends";
      return `Repeat ${stepOf(facts)} by hand with the browser's developer tools open (Network) and look at the answer of ${endpoint}. It holds what the case expects → the test's expectation or data is wrong; it does not → the server answered the action wrongly: a bug — give the developers the request and the time of the run.`;
    },
  },
];

const CHECK_DID_NOT_MATCH: Rule = {
  cause: "check did not match",
  matches: () => true,
  checkByHand: (facts) =>
    `Do ${stepOf(facts)} by hand. The app shows what the run saw → a bug or a changed requirement (check the ticket); what the case expects → the test or its data.`,
};

const explained = (cause: Cause, checkByHand: string, note?: string): Explained => ({ verdict: VERDICT_OF[cause], cause, checkByHand, note });

/**
 * The first rule that matches names the cause; a failure no rule names is a check that did not match.
 * A known bug counts only at its own step: there it is grey and waits for the fix; a pass says it looks
 * fixed; a failure anywhere else is read like any other — the bug is not what failed it this time.
 */
export function explainFailure(facts: FailureFacts): Explained {
  const bug = facts.knownBug;
  if (bug && facts.passed) {
    const filed = bug.kind !== "question" && bug.kind !== "not filed";
    const what = bug.kind === "question" ? `The product may have changed while "${bug.ticket}" waited` : filed ? `${bug.ticket} looks fixed` : "The bug, never filed, looks fixed";
    const tracker = filed ? ` once ${bug.ticket} is closed in the tracker (still open → the row stays: say it can be closed)` : "";
    return explained(
      "known bug looks fixed",
      `${what}. Run the test once more, alone: green again → npm run known-bugs -- close moves its row to "## Closed" of specs/known-bugs.md${tracker}; red → the test no longer catches the bug: fix the test.`,
    );
  }
  if (bug?.cameBack && facts.step === bug.step) {
    return explained(
      "known bug came back",
      `It passed in an earlier run, so the bug looked fixed; now it fails at step "${bug.step}" again. Do the step by hand: it fails → ${bug.kind === "question" || bug.kind === "not filed" ? "the bug is back — file it (on the user's yes)" : `reopen ${bug.ticket}`}; it works → the test or its data.`,
    );
  }
  if (bug && facts.step === bug.step) {
    const since = bug.since ? ` since ${bug.since}` : "";
    const waiting =
      bug.kind === "question"
        ? `Waiting for an answer${since} — ${bug.ticket.replace(/^question:\s*/i, "")}. The answer decides: a bug → its ticket in the row; as intended → the case and the test corrected, the row closed.`
        : bug.kind === "not filed"
          ? `A bug not filed yet${since}: its text is in the plan's change log — filed in the tracker only after the user's yes, then its ticket goes in the row.`
          : `Nothing to do while ${bug.ticket} is open.`;
    const next = bug.kind === "question" || bug.kind === "not filed" ? "" : " When this test passes, run it once more.";
    return explained("known bug", `${waiting} It still fails at step "${bug.step}".${next}`);
  }
  const rule = RULES.find(({ matches }) => matches(facts)) ?? CHECK_DID_NOT_MATCH;
  const note = [bugElsewhere(facts), stillListed(facts), notGreenYet(facts)].filter(Boolean).join(" ") || undefined;
  // A test never green as it is now: an element it cannot find is first its own locator, not a bug.
  if (rule.cause === "element not found" && facts.unproven) {
    return {
      verdict: "Not a bug — the test needs fixing",
      cause: rule.cause,
      checkByHand: `A new or changed test — its locator is not proven on the stand yet: heal it (/heal). ${rule.checkByHand(facts)}`,
      note,
    };
  }
  return movedUnder(rule.cause, facts, note) ?? explained(rule.cause, rule.checkByHand(facts), note);
}

/**
 * The verdict from what moved under the test since its last green run (what-changed.ts), where the cause lets it
 * (causes.json `moved`): the test changed → look at it first (any of them); the product changed where it failed → its
 * ticket decides (a check, a wait); a check with something searched and nothing found → no change there. Else the
 * cause's own verdict stays — and without a look at the product (no product source, a run not through
 * test:regression) a check reads "Not explained by the run".
 */
function movedUnder(cause: Cause, facts: FailureFacts, note?: string): Explained | undefined {
  const moved = facts.changed;
  const kind = MOVED_OF[cause];
  if (!moved || !kind) return undefined;
  const at = (verdict: Verdict, checkByHand: string): Explained => ({ verdict, cause, checkByHand, note });
  // First: the change that explains it is not on the stand yet (merged after the build it serves) → a deploy, never a heal.
  if (moved.standOlder) {
    const { built, tickets, by } = moved.standOlder;
    const what = by === "test" ? `The test changed for ${tickets.join(", ")}` : `The product changed what ${stepOf(facts)} checks in ${tickets.join(", ")}`;
    return at(MOVED.standOlder, `${what}, merged after the build the stand serves (built ${built}). The stand has not got it: do not heal the test to what the stand shows now — redeploy the stand, then rerun.`);
  }
  if (moved.test) {
    const how = moved.test.local ? `is changed on this machine, not committed (${moved.test.files.join(", ")})` : `changed in ${moved.test.commit} (${moved.test.files.join(", ")})`;
    return at(MOVED.test, `The test, its plan or what it uses ${how} after the last green run (${moved.since}). Read that change against the case first; the test right → the product is next (npm run product:changes).`);
  }
  if (kind === "product") return undefined;
  if (moved.product) {
    const { ticket, commit, subject, repo, files, needle } = moved.product;
    return at(
      MOVED.product,
      `${ticket ?? "A commit"} changed what ${stepOf(facts)} checks: ${repo} ${commit} "${subject}" (${files.join(", ")}), found by ${needle}. Read ${ticket ?? "the commit"}: the new behaviour is intended → refresh the feature's plan (the agent: heal); it is not → a bug (the agent writes it with the run's evidence).`,
    );
  }
  if (kind === "check" && moved.searched) {
    return at(
      MOVED.nothingFound,
      `Neither the test nor the product (${moved.sources.join(", ")}) changed what ${stepOf(facts)} checks since ${moved.since}. Repeat it by hand: the app shows what the run saw → a bug, or the stand runs another build than the product's source; it shows what the case expects → the stand's data at the run.`,
    );
  }
  return undefined;
}

const bugElsewhere = ({ knownBug }: FailureFacts): string | undefined =>
  knownBug && `Known bug ${knownBug.ticket} is at step "${knownBug.step}" — this failure is not it.`;

/** A 404/405 on a path the contract still lists: the server breaks its own contract — or, through an id in the path, the item is gone. */
function stillListed({ contract }: FailureFacts): string | undefined {
  if (!contract?.listed) return undefined;
  const throughId = contract.listed.includes("{");
  return `The API's contract (${contract.docs}) still lists ${contract.listed}${throughId ? " — the item asked for may be gone (stand data); if not," : " —"} the server breaks its own contract.`;
}

/** What the contract or the page says under a test never green as it is now — a lead for its heal, not a product change. */
function notGreenYet({ unproven, contract, screen }: FailureFacts): string | undefined {
  if (!unproven) return undefined;
  const lead = screen
    ? `the page shows "${screen.shown}" where the test looks for "${screen.expected}"`
    : contract && !contract.listed
      ? `the API's contract (${contract.docs}) does not list ${contract.path}${contract.similar ? ` — it lists ${contract.similar}` : ""}`
      : undefined;
  return lead && `A new or changed test, not green on the stand yet — so not read as a product change: ${lead}.`;
}
