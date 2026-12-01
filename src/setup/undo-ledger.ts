/**
 * How the undo journal (undo-journal.ts) reads its lines and when it stops trying an undo — no imports, so
 * the kit's own tests load it (bin/test/undo-ledger.test.mjs).
 *
 * Lines: `{open: entry}` when a test writes an undo, `{done: id}` once it is put back, `{attempt: id}` for each
 * sweep that sent it and got no put-back status, `{gaveUp: id}` once the sweep stops trying it. An undo done or
 * given up is closed: no sweep sends it again, and a file holding only closed undos is removed.
 */

/** An undo is given up once a sweep fails it for the third time… */
export const UNDO_MAX_ATTEMPTS = 3;
/** …or fails it when older than this; a PUT or PATCH older than this is given up unsent. */
export const UNDO_MAX_AGE_HOURS = 24;
const MAX_AGE_MS = UNDO_MAX_AGE_HOURS * 60 * 60_000;

interface Line<T> {
  open?: T;
  done?: string;
  attempt?: string;
  gaveUp?: string;
}

/** The undos of one journal file still open, oldest first, each with the sweeps that failed it so far. */
export function readLedger<T extends { id: string }>(text: string, parse: (line: string) => unknown = JSON.parse): { entry: T; attempts: number }[] {
  const open = new Map<string, { entry: T; attempts: number }>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let record: Line<T>;
    try {
      record = parse(line) as Line<T>;
    } catch {
      continue; // a line a killed worker left half written: its undo never started
    }
    if (record.open) open.set(record.open.id, { entry: record.open, attempts: 0 });
    const known = record.attempt ? open.get(record.attempt) : undefined;
    if (known) known.attempts += 1;
    if (record.done) open.delete(record.done);
    if (record.gaveUp) open.delete(record.gaveUp);
  }
  return [...open.values()];
}

/** A PUT or PATCH older than the max age is never sent: its body would put back a state long since changed again. */
export const staleUnsent = (entry: { method: string; at: number }, now: number): boolean =>
  (entry.method === "PUT" || entry.method === "PATCH") && now - entry.at > MAX_AGE_MS;

/** After a failed send (`attempts` counts this one): given up at the third, or when the undo is older than the max age. */
export const giveUpAfter = (attempts: number, at: number, now: number): boolean => attempts >= UNDO_MAX_ATTEMPTS || now - at > MAX_AGE_MS;
