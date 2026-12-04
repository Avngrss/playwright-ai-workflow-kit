import fs from "node:fs";
import path from "node:path";

/**
 * specs/known-bugs.md — the tests that fail on something known and waiting on people: a bug filed, a bug not filed
 * yet, or a question asked. The run marks each one itself (fixtures/reporting.fixture.ts): grey while it fails at its
 * step, red once it passes. Rows under `## Closed` are the history and mark no test. `npm run known-bugs` keeps the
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
  return knownBugs().find((bug) => bug.layer === layer && (title === bug.test || title.startsWith(`${bug.test} · `)));
}
