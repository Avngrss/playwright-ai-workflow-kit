import fs from "node:fs";
import path from "node:path";
import { chromium, request, type Browser } from "@playwright/test";
import { safeLogger } from "../logging/safe-logger.helper";
import { SECRET_NAME } from "../reporting/secret-scrub.reporter";
import { apiHeaders } from "./auth/auth";
import { authConfig } from "./auth/auth-config";
import { missingUrl, urlOf } from "./platforms";
import { giveUpAfter, readLedger, staleUnsent, UNDO_MAX_AGE_HOURS, UNDO_MAX_ATTEMPTS } from "./undo-ledger";

/**
 * The journal lives in state/undo-journal/ of the machine that ran (git-ignored). The CI templates
 * (.github/workflows/playwright.yml, ci/gitlab/gitlab-ci.yml) do not keep state/ between jobs: a CI job cut
 * short is put back only by the marker sweep (src/data/sweeps.ts), unless the project caches that folder.
 */
/**
 * The request that puts back what a test created or changed (`cleanup.undo`): its client builds it beside
 * the change (`addresses.createUndo(id)`, `profiles.updateUndo(id, before)`), so the test never writes a path.
 */
export interface UndoRequest {
  method: "DELETE" | "PUT" | "PATCH" | "POST";
  /** Relative to the app's API address, like the client's own paths (`addresses/42`). */
  path: string;
  /** The body: what the entity is put back to, for a PUT or a PATCH. */
  data?: unknown;
  /** What it puts back, for the log and the report ("address AQA 9k2…"). */
  label: string;
}

/** One undo on disk: the request, the app and role it is sent as, and who wrote it when. */
export interface UndoEntry extends UndoRequest {
  id: string;
  platform: string;
  role: string;
  at: number;
  run: string;
  test: string;
}

/** An undo younger than this is kept: a parallel run (another checkout, another CI job) may still need it. */
export const UNDO_MIN_AGE_MINUTES = 30;

const ROOT = path.resolve(__dirname, "..", "..");
const JOURNAL = path.join(ROOT, "state", "undo-journal");
const SECRET_REF = /\$\{([A-Z0-9_]+)\}/g;

/** This run's id: the run's global setup sets it, so its workers write under one name; a lone worker uses its own. */
export const runId = (): string => (process.env.AQA_RUN_ID ??= `${Date.now().toString(36)}-${process.pid}`);

/** One file per worker: its lines are never written by two processes at once. */
const fileOf = (): string => path.join(JOURNAL, `${runId()}.${process.pid}.jsonl`);

/** A secret of .env is kept on disk by its name (`${APP_TOKEN}`) and read back from .env when the undo is sent. */
function hideSecrets(line: string): string {
  const secrets = Object.entries(process.env)
    .filter(([name, value]) => SECRET_NAME.test(name) && typeof value === "string" && value.length >= 4)
    .sort(([, a], [, b]) => String(b).length - String(a).length);
  return secrets.reduce((text, [name, value]) => text.split(JSON.stringify(value).slice(1, -1)).join(`\${${name}}`), line);
}

function showSecrets(line: string): string {
  return line.replace(SECRET_REF, (ref, name: string) =>
    SECRET_NAME.test(name) && process.env[name] !== undefined ? JSON.stringify(process.env[name]).slice(1, -1) : ref,
  );
}

/** Writes the undo down before the test goes on: a run cut short after this line still has it. */
export function openUndo(undo: UndoRequest, where: { platform: string; role: string; test: string }): UndoEntry {
  const entry: UndoEntry = { ...undo, ...where, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), run: runId() };
  fs.mkdirSync(JOURNAL, { recursive: true });
  fs.appendFileSync(fileOf(), `${hideSecrets(JSON.stringify({ open: entry }))}\n`);
  return entry;
}

/** Strikes the undo out once it is done: its file then says the entity is back as it was. */
export function closeUndo(entry: UndoEntry, file = fileOf()): void {
  fs.appendFileSync(file, `${JSON.stringify({ done: entry.id })}\n`);
}

/** A status that says the entity is back: a success, or a 404 — already gone. */
export const putBack = (status: number): boolean => status < 300 || status === 404;

/** Sends one undo as its role, signed in the way the tests are, and answers its status. */
export async function sendUndo(entry: UndoEntry, launch: () => Promise<Browser>, timeout: number): Promise<number> {
  const apiBase = urlOf(entry.platform, "api");
  if (!apiBase) throw new Error(missingUrl(entry.platform, "api"));
  const headers = entry.role === "none" ? {} : await apiHeaders(launch, { platform: entry.platform, role: entry.role });
  const api = await request.newContext({ baseURL: `${apiBase.replace(/\/+$/, "")}/`, extraHTTPHeaders: headers, ignoreHTTPSErrors: true });
  try {
    return (await api.fetch(entry.path, { method: entry.method, data: entry.data, timeout })).status();
  } finally {
    await api.dispose();
  }
}

/** A process still running: its run may still need its undos, whatever their age. */
function running(pid: number): boolean {
  if (!Number.isInteger(pid) || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The undos of one journal file still open (not done, not given up), oldest first, with the sweeps that failed each. */
function openEntries(file: string): { entry: UndoEntry; attempts: number }[] {
  return readLedger<UndoEntry>(fs.readFileSync(file, "utf8"), (line) => JSON.parse(showSecrets(line)));
}

/** Notes one more failed send of an undo, or that the sweep stops trying it (undo-ledger.ts). */
const note = (file: string, record: { attempt: string } | { gaveUp: string }): void => fs.appendFileSync(file, `${JSON.stringify(record)}\n`);

/**
 * Puts back what runs cut short left — removed, or changed back — from every undo the journal still holds:
 * any app, any entity, nested or not, with no list of entity types. Only the apps of this run (`apps`,
 * every app when not given). An undo of a run still going, or younger than UNDO_MIN_AGE_MINUTES, is kept,
 * unless it is the run that is ending (`ownRun`): its tests are over. Newest first, as a test's own
 * teardown runs them; an app whose sign-in fails is left for the next run, never retried here.
 * An undo answering no put-back status is tried again by later sweeps, at most UNDO_MAX_ATTEMPTS times in all;
 * then — or on a failure once older than UNDO_MAX_AGE_HOURS — it is given up and said once in the log. A PUT or
 * PATCH older than UNDO_MAX_AGE_HOURS is given up unsent: its body would undo later changes (undo-ledger.ts).
 */
export async function replayUndos(apps?: readonly string[], ownRun?: string): Promise<void> {
  const files = fs.existsSync(JOURNAL) ? fs.readdirSync(JOURNAL).filter((name) => name.endsWith(".jsonl")) : [];
  if (files.length === 0) return;
  let browser: Browser | undefined;
  const launch = async () => (browser ??= await chromium.launch());
  // A role that could not sign in, or an app that did not answer, is not asked again in this sweep.
  const unreachable = new Set<string>();
  const giveUp = (entry: UndoEntry, file: string, why: string): void => {
    note(file, { gaveUp: entry.id });
    safeLogger.info(`[sweep] gave up putting back ${entry.label} (${entry.test}): ${why} — check it on the stand by hand`);
  };
  try {
    const now = Date.now();
    const due = files.flatMap((name) => {
      const file = path.join(JOURNAL, name);
      const pid = Number(name.split(".").at(-2));
      return openEntries(file)
        .filter(({ entry }) => !apps || apps.includes(entry.platform))
        .filter(({ entry }) => entry.run === ownRun || (!running(pid) && now - entry.at >= UNDO_MIN_AGE_MINUTES * 60_000))
        .map((open) => ({ ...open, file }));
    });
    for (const { entry, attempts, file } of due.sort((a, b) => b.entry.at - a.entry.at)) {
      if (staleUnsent(entry, now)) {
        giveUp(entry, file, `a ${entry.method} older than ${UNDO_MAX_AGE_HOURS} h is not sent`);
        continue;
      }
      const as = `${entry.platform}:${entry.role}`;
      if (unreachable.has(as)) continue;
      let problem: string | undefined;
      let tried = attempts;
      try {
        const status = await sendUndo(entry, launch, 10_000);
        if (!putBack(status)) {
          problem = `answered ${status}`;
          tried += 1;
          note(file, { attempt: entry.id });
        }
      } catch (error) {
        // The app or the sign-in failed, not the undo: no attempt counted, only the age.
        problem = (error as Error).message.split("\n")[0];
        unreachable.add(as);
      }
      if (problem && giveUpAfter(tried, entry.at, now)) {
        giveUp(entry, file, `${problem}${tried >= UNDO_MAX_ATTEMPTS ? ` (${tried} sweeps)` : `, older than ${UNDO_MAX_AGE_HOURS} h`}`);
        continue;
      }
      if (problem) {
        safeLogger.info(`[sweep] could not put back ${entry.label} (${entry.test}): ${problem}`);
        continue;
      }
      closeUndo(entry, file);
      safeLogger.info(`[sweep] put back ${entry.label} (${entry.test})`);
    }
  } finally {
    await browser?.close();
  }
  // A file whose undos are all put back or given up has nothing left to say.
  for (const name of files) {
    const file = path.join(JOURNAL, name);
    if (fs.existsSync(file) && !running(Number(name.split(".").at(-2))) && openEntries(file).length === 0) fs.rmSync(file, { force: true });
  }
}

/** The role an undo is sent as: the one asked for, or the app's default role. */
export const undoRole = (platform: string, role: string): string => role || authConfig(platform).defaultRole;
