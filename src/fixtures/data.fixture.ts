import path from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { closeUndo, openUndo, putBack, sendUndo, undoRole, type UndoRequest } from "../setup/undo-journal";
import { beforeUndos, pendingUndos } from "./api.fixture";
import { expect, test as base } from "./auth.fixture";

/** Undo steps a test registers for what it created or changed (agents/rules/data-and-fixtures.md). */
export interface Cleanup {
  /**
   * What the test created or changed on the stand, put back by the request its client builds beside the
   * change (`addresses.createUndo(id)`). Written to the run's undo journal before the test goes on
   * (src/setup/undo-journal.ts), so a run cut short is put back by the next run's sweep. Sent as the
   * test's role, or as `as`.
   */
  undo(request: UndoRequest, options?: { as?: string }): void;
  /** What lives only in this run (a tab, a route) — never written down, so never put back after a crash. */
  add(step: () => Promise<unknown>): void;
}

/** An undo slower than this is reported as a leftover for the sweep; its request may still finish. */
const UNDO_LIMIT_MS = 10_000;
/** All of a test's undos together; what is left after it is reported, never run. */
const UNDOS_LIMIT_MS = 40_000;

/**
 * The shared data layer — `cleanup`, the same for every app. Part of the template, never edited in a
 * test home: an app's own data fixtures (bound clients of the signed-in role, disposable data) go to
 * src/fixtures/<app>/data.fixture.ts (`npm run app:add -- <app>` creates it), which sits on top
 * of this chain and so has `authHeaders` and `cleanup`.
 */
export const test = base.extend<{ cleanup: Cleanup }>({
  // Runs after the test, newest first, also when it failed; a failing undo is reported, never thrown.
  // The API context runs what is left before it closes, whichever of the two ends first. Its own
  // timeout: undos at the end of a long test never turn it red.
  cleanup: [
    async ({ platform, role }, use, testInfo) => {
      const steps: Array<(limit: number) => Promise<unknown>> = [];
      const spec = path.relative(path.resolve(__dirname, "..", ".."), testInfo.file).split(path.sep).join("/");
      // A browser only when an undo's role must sign in afresh.
      let browser: Browser | undefined;
      const launch = async () => (browser ??= await chromium.launch());
      const runAll = async () => {
        // Another role's browser an undo closes is still open for what must come first (a known bug's screens).
        await beforeUndos.get(testInfo)?.();
        const deadline = Date.now() + UNDOS_LIMIT_MS;
        for (const run of steps.splice(0).reverse()) {
          const left = deadline - Date.now();
          const limit = Math.min(UNDO_LIMIT_MS, left);
          const problem = left < 1_000 ? "no time left for an undo" : await undoProblem(() => run(limit), limit);
          if (problem) testInfo.annotations.push({ type: "cleanup-failed", description: problem });
        }
      };
      pendingUndos.set(testInfo, runAll);
      await use({
        undo: (request, options) => {
          const as = options?.as ?? role;
          const entry = openUndo(request, { platform, role: as === "none" ? "none" : undoRole(platform, as), test: `${spec} › ${testInfo.title}` });
          steps.push(async (limit) => {
            const status = await sendUndo(entry, launch, limit);
            if (putBack(status)) closeUndo(entry);
            return status;
          });
        },
        add: (step) => steps.push(() => step()),
      });
      await runAll();
      pendingUndos.delete(testInfo);
      await browser?.close();
    },
    { timeout: UNDOS_LIMIT_MS + 20_000 },
  ],
});

/** What went wrong with one undo: it threw, answered 300 or more (a 404 aside — already gone), or was too slow. */
async function undoProblem(step: () => Promise<unknown>, limit: number): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve(`an undo took over ${Math.round(limit / 1000)} s`), limit);
  });
  try {
    return await Promise.race([step().then(answerProblem), tooSlow]);
  } catch (error) {
    return String(error);
  } finally {
    clearTimeout(timer);
  }
}

/** A status (a journal undo's answer), a response (`status()`) or an answer read with answerOf (`status`): 300 or more is a failure, a 404 aside. */
function answerProblem(result: unknown): string | undefined {
  const raw = typeof result === "number" ? result : (result as { status?: unknown } | undefined)?.status;
  const status = typeof raw === "function" ? (raw as () => unknown).call(result) : raw;
  return typeof status === "number" && status >= 300 && status !== 404 ? `an undo answered ${status}` : undefined;
}

export { expect };
