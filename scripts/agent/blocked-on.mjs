/**
 * The cases a known bug keeps waiting: the plans' *Not now* lines Blocked on it — each names the bug's watcher, the
 * case id its test's title starts with or its ticket (plans.md §Known bugs, "A case the bug stops"). Read when the
 * bug looks gone — `npm run known-bugs -- close` and a run whose known bug's test passed ("Known bug looks fixed"):
 * those cases can be planned again. Planning them is the user's call, never done on their behalf; this only names them.
 */
import { readPlans } from "../gate/plans.mjs";

export const ID = /^[A-Z][A-Z0-9]*-\d+$/;

/** The case id a known-bugs row's Test starts with ("TC-101" or "TC-101 · …"); null for a title without one. */
export const caseIdOf = (test) => /^([A-Z][A-Z0-9]*-\d+)(?=$|\s)/.exec((test ?? "").trim())?.[1] ?? null;

/** The id as a word of the text — TC-12 is not found in TC-123. */
export const names = (text, id) => new RegExp(`(^|[^A-Za-z0-9-])${id.replace(/-/g, "\\-")}(?![0-9])`).test(text);

/** A row's watchers: the case id its Test starts with, and its ticket when that is an id. */
export const watchersOf = ({ test, ticket }) => [caseIdOf(test), ID.test((ticket ?? "").trim()) ? ticket.trim() : null].filter(Boolean);

/** A Not now line waits on one of the watchers — its own case left out. */
export const waitsOn = ({ title, line }, watchers) => watchers.some((id) => !title.startsWith(`${id} `) && names(line, id));

/** The Blocked *Not now* lines naming the row's case id or its ticket: [{ plan, ids, title }]. */
export function blockedOn(root, row) {
  const watchers = watchersOf(row);
  if (!watchers.length) return [];
  return readPlans(root).flatMap(({ plan, notNow }) =>
    notNow.filter((line) => line.status === "blocked" && waitsOn(line, watchers)).map(({ ids, title }) => ({ plan, ids, title })),
  );
}

/** One line a case: "<its title, the case id first> — <plan>". */
export const shownBlocked = (found) => found.map(({ plan, title }) => `${title} — ${plan}`);
