import fs from "node:fs";
import path from "node:path";

/**
 * specs/known-bugs.md — the tests that fail on something known and waiting on people: a bug filed, a bug not filed
 * yet, or a question asked. The run marks each one itself (fixtures/reporting.fixture.ts): grey while it fails at its
 * step, green with a "looks fixed" tag once it passes, red "came back" when it fails at its step again after a pass. Rows under `## Closed` are the history and mark no test. `npm run known-bugs` keeps the
 * file (the verify skill: "When the stand differs").
 */
export const KNOWN_BUGS_FILE = path.resolve(__dirname, "..", "..", "specs", "known-bugs.md");

/** What the row waits for: a filed ticket's fix, the user's yes to file the bug, or an answer to a question. */
export type KnownBugKind = "filed" | "not filed" | "question";

export interface KnownBug {
  /** The test's full title, or the case id its title starts with ("TC-101"). */
  test: string;
  /** api, ui or e2e — the layer the row's test runs in. */
  layer: string;
  /** The Ticket cell: the ticket's id, "not filed", or "question: <what was asked, of whom>". */
  ticket: string;
  kind: KnownBugKind;
  /** The step the bug fails, as the test titles it. */
  step: string;
  /** The day the row was added (YYYY-MM-DD). */
  since: string;
  /** The ticket's address, from the file's `ticket link:` line — a filed ticket only. */
  url?: string;
  /** Its test passed in an earlier run on this machine (lookedFixed): failing at its step again, the bug came back. */
  cameBack?: boolean;
}

const cellsOf = (line: string): string[] =>
  line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim().replace(/^`|`$/g, ""));

export const kindOf = (ticket: string): KnownBugKind => (/^question\b/i.test(ticket) ? "question" : /^not filed\b/i.test(ticket) ? "not filed" : "filed");

/** Whole days since the row's date (YYYY-MM-DD), or undefined when it is not a date. */
export function daysSince(since: string, now = Date.now()): number | undefined {
  const at = Date.parse(since);
  return Number.isNaN(at) ? undefined : Math.floor((now - at) / 86_400_000);
}

/** How the row reads in a report: the ticket, or what it still waits for and how long. */
export function waitingFor(bug: Pick<KnownBug, "ticket" | "kind" | "since">, now = Date.now()): string {
  if (bug.kind === "filed") return bug.ticket;
  const days = daysSince(bug.since, now);
  const age = days === undefined ? "" : ` for ${days} day${days === 1 ? "" : "s"}`;
  return bug.kind === "question" ? `${bug.ticket} — unanswered${age}` : `bug not filed${age}`;
}

/** The rows of a known-bugs file's text that mark tests — those above `## Closed`. */
export function knownBugsIn(text: string): KnownBug[] {
  const unix = text.replace(/\r\n/g, "\n");
  const link = /^- ticket link:\s*(\S+)/m.exec(unix)?.[1];
  // `## Closed` keeps the history: its rows mark no test.
  const rows = unix
    .split(/^## Closed\b/m)[0]
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map(cellsOf)
    .filter(([test]) => test && test !== "Test" && !/^-+$/.test(test));
  return rows.map(([test, layer = "", ticket = "", step = "", since = ""]) => {
    const kind = kindOf(ticket);
    return { test, layer: layer.toLowerCase(), ticket, kind, step, since, url: kind === "filed" && link?.includes("{id}") ? link.replace("{id}", ticket) : undefined };
  });
}

export function knownBugs(): KnownBug[] {
  return fs.existsSync(KNOWN_BUGS_FILE) ? knownBugsIn(fs.readFileSync(KNOWN_BUGS_FILE, "utf8")) : [];
}

/** A ticket's address from the file's `ticket link:` line (`https://tracker.example/issue/{id}`); none without one or a tracker. */
export function ticketUrl(ticket: string): string | undefined {
  if (!fs.existsSync(KNOWN_BUGS_FILE)) return undefined;
  const link = /^- ticket link:\s*(\S+)/m.exec(fs.readFileSync(KNOWN_BUGS_FILE, "utf8"))?.[1];
  return link?.includes("{id}") ? link.replace("{id}", ticket) : undefined;
}

/** The known bug a test is marked with — its row names the test (its title or its case id) and its layer. */
export function knownBugOf(title: string, layer: string): KnownBug | undefined {
  const bug = knownBugs().find((each) => each.layer === layer && (title === each.test || title.startsWith(`${each.test} · `)));
  return bug && lookedFixed(bug) ? { ...bug, cameBack: true } : bug;
}

/**
 * The rows whose test passed in a run on this machine (state/known-bugs-fixed.json, per machine like the rest of
 * state/): a passing known bug's test is green — its row stays until the ticket is retested and closed, so a later run
 * failing at the row's step again reads "the bug came back", red, never grey. A row is keyed by its test, layer, ticket
 * and date: a row added again for the same test is a new row.
 */
export const FIXED_FILE = path.resolve(__dirname, "..", "..", "state", "known-bugs-fixed.json");

const keyOf = (bug: Pick<KnownBug, "test" | "layer" | "ticket" | "since">): string => [bug.test, bug.layer, bug.ticket, bug.since].join(" | ");

function fixedRows(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(FIXED_FILE, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

/** The day the row's test first passed on this machine — undefined while it has never passed. */
export function lookedFixed(bug: Pick<KnownBug, "test" | "layer" | "ticket" | "since">): string | undefined {
  return fixedRows()[keyOf(bug)];
}

/** Keeps the rows whose test passed in this run, and drops the rows no longer in specs/known-bugs.md. */
export function rememberFixed(passed: Array<Pick<KnownBug, "test" | "layer" | "ticket" | "since">>, today = new Date().toISOString().slice(0, 10)): void {
  const before = fixedRows();
  const open = new Set(knownBugs().map(keyOf));
  const kept: Record<string, string> = Object.fromEntries(Object.entries(before).filter(([key]) => open.has(key)));
  for (const bug of passed) kept[keyOf(bug)] ??= today;
  if (JSON.stringify(kept) === JSON.stringify(before)) return;
  fs.mkdirSync(path.dirname(FIXED_FILE), { recursive: true });
  fs.writeFileSync(FIXED_FILE, `${JSON.stringify(kept, null, 2)}\n`);
}
