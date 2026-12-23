import { request, type APIRequestContext, type TestInfo } from "@playwright/test";
import { expect, test as reportingTest } from "./reporting.fixture";
import { defaultPlatform, missingUrl, urlOf } from "../setup/platforms";

/** The undos a running test has not run yet (data.fixture.ts `cleanup`), run before its API context closes. */
export const pendingUndos = new WeakMap<TestInfo, () => Promise<void>>();

/** What must happen before a test's first undo runs, wherever the undos run (pages.fixture.ts: a known bug's screens). */
export const beforeUndos = new WeakMap<TestInfo, () => Promise<void>>();

/**
 * API layer. `platform` is the app a test belongs to — set by its Playwright project
 * (playwright.config.ts builds one set of projects per app of specs/project-map.md); a one-app test
 * home never needs it. `apiRequestContext` targets that app's API (its address from .env, by the
 * name in the map — specs never read process.env) whatever project runs, so UI specs that need API
 * preconditions hit the API, not the UI app. Paths are relative to it (`items/42`, no leading
 * slash). Bound clients built on it (`agents/rules/api.md`) go to the app's own
 * src/fixtures/<app>/data.fixture.ts, never here; the signed-in role's headers come from
 * auth.fixture.ts (`authHeaders`).
 */
export const test = reportingTest.extend<{ platform: string; apiRequestContext: APIRequestContext }>({
  platform: [defaultPlatform(), { option: true }],
  // Its own timeout: the undos it may run before closing never turn a long test red (data.fixture.ts).
  apiRequestContext: [
    async ({ platform }, use, testInfo) => {
      const baseURL = urlOf(platform, "api");
      if (!baseURL) throw new Error(missingUrl(platform, "api"));
      const context = await request.newContext({ baseURL: `${baseURL.replace(/\/+$/, "")}/`, ignoreHTTPSErrors: true });
      await use(context);
      await pendingUndos.get(testInfo)?.();
      await context.dispose();
    },
    { timeout: 60_000 },
  ],
});

export { expect };
