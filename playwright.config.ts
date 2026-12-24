import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";

import dotenv from "dotenv";
import vocabulary from "./scripts/report/causes.json";
import path from "node:path";
import { testIdOf, zoneAndLocaleOf } from "./src/setup/app-wide";
import { preferOsCacheOverSandbox } from "./src/setup/browsers-path";
import { skipIpv6LookupWhenAsked } from "./src/setup/network";
import { isRegistered, platforms, urlOf, type Platform } from "./src/setup/platforms";

preferOsCacheOverSandbox();
dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });
skipIpv6LookupWhenAsked();
// Test code's own clock: `new Date()` math in a worker gives the same day and hour on every machine (a laptop
// in UTC+3, CI in UTC). The runner keeps the machine's zone, so the run summary shows the reader's time.
if (process.env.TEST_WORKER_INDEX !== undefined) process.env.TZ = "UTC";

type Options = { platform: string };

/**
 * Retries only for the stand's errors (scripts/report/causes.json `retryOn`): no answer, a 502–504, a dropped
 * connection, a crashed browser. A failed check, a missing element or the test's own code is red on its first run —
 * never "passed on a retry". `--retries N` on the command line retries any failure.
 */
const STAND_ERROR = new RegExp(vocabulary.retryOn.patterns.join("|"));
const retriesOnStandErrors = (count: number) => [{ count, condition: STAND_ERROR }];
type Projects = NonNullable<PlaywrightTestConfig<Options>["projects"]>;
const SEP = "[\\\\/]";

/**
 * One set of projects per app of specs/project-map.md §Apps and services — `smoke:<app>`, `sign-in:<app>`,
 * `api:<app>`, `ui:<app>`, `e2e:<app>` from the first app on, so a second app adds projects and
 * renames none. Each takes only its app's folders (tests/<layer>/<app>/…), opens and signs in to its
 * own app (its addresses and ```auth block), and waits only for its own smoke — a dead stand of one
 * app stops only that app's tests. The smoke and the account checks run once per app. Run one app:
 * --project="*:<app>"; one layer of every app: --project="ui*". The app is each test's `platform`
 * option and its report label and tag. Before the first app is set up: plain smoke, sign-in, api, ui, e2e.
 */
function projectsOf(app: Platform, all: Platform[]): Projects {
  const perApp = isRegistered();
  const name = (layer: string) => (perApp ? `${layer}:${app.slug}` : layer);
  const specs = (layer: string) => new RegExp(`tests${SEP}${layer}${SEP}${perApp ? `${app.slug}${SEP}` : ""}.*\\.${layer}\\.spec\\.ts$`);
  const others = all.filter((other) => other.slug !== app.slug).map((other) => other.slug);
  // The app's web address, the attribute its elements carry for tests (the map's ```app-wide `test id:`) and
  // the time zone and language its pages run in (`timezone:`, `locale:`; UTC and en-US without them — as on CI).
  const web = { platform: app.slug, baseURL: urlOf(app.slug, "ui"), testIdAttribute: testIdOf(app.slug), ...zoneAndLocaleOf(app.slug) };
  const browser = { ...devices["Desktop Chrome"], ...web };
  const common = { metadata: { platform: app.slug }, dependencies: [name("smoke")] };
  return [
    // Smoke: "is the stand alive?" — the template's stand check (the map's `alive:` lines), no account, seconds.
    // The app's other projects depend on it, so a dead stand stops the run instead of failing hundreds of tests.
    // It needs no credentials: a machine without them, an app without a login or with its own one is checked the
    // same way. Each feature joins `npm run test:smoke` with one test of its own tagged @smoke
    // (specs/project-map.md §Smoke) — it runs in its layer and never stops the others. Run only
    // regression with --no-deps when the stand is known to be up.
    {
      name: name("smoke"),
      testDir: "./tests/smoke",
      testMatch: /stand\.smoke\.spec\.ts$/,
      // The smoke files declare every app's checks, each tagged with its app; this app runs its own.
      grepInvert: others.length ? new RegExp(`@(${others.join("|")})(\\s|$)`) : undefined,
      retries: 0,
      metadata: common.metadata,
      use: browser,
    },
    // Accounts: each role's sign-in (the first account; `npm run auth:sign-in` the others). Nothing waits for it —
    // a refused sign-in fails only its role's tests, and a role without credentials on this machine is skipped.
    {
      name: name("sign-in"),
      testDir: "./tests/smoke",
      testMatch: /sign-in\.smoke\.spec\.ts$/,
      grepInvert: others.length ? new RegExp(`@(${others.join("|")})(\\s|$)`) : undefined,
      retries: 0,
      dependencies: [name("smoke")],
      metadata: common.metadata,
      use: browser,
    },
    { name: name("api"), testMatch: specs("api"), ...common, use: { platform: app.slug, baseURL: urlOf(app.slug, "api") } },
    { name: name("ui"), testMatch: specs("ui"), ...common, use: browser },
    {
      name: name("e2e"),
      testMatch: specs("e2e"),
      ...common,
      retries: retriesOnStandErrors(vocabulary.retryOn.e2e),
      timeout: 60_000,
      use: { ...browser, navigationTimeout: 30_000, actionTimeout: 15_000 },
    },
    // Other browsers and a phone: only UI tests tagged for them (specs/project-map.md §Allowed tags) —
    // `npm run test:cross-browser`, `npm run test:responsive`. Names do not start with `ui`, so the
    // regular runs (`--project=ui*`) never pick them up. Their browsers: `npm run browsers:install:all`.
    { name: name("firefox"), testMatch: specs("ui"), grep: /@cross-browser/, ...common, use: { ...devices["Desktop Firefox"], ...web } },
    { name: name("webkit"), testMatch: specs("ui"), grep: /@cross-browser/, ...common, use: { ...devices["Desktop Safari"], ...web } },
    { name: name("mobile"), testMatch: specs("ui"), grep: /@responsive/, ...common, use: { ...devices["Pixel 5"], ...web } },
  ];
}

export default defineConfig<Options>({
  // AQA leftovers are swept before and after every run, however it was started (sweep.global.ts).
  globalSetup: "./src/setup/sweep.global.ts",
  globalTeardown: "./src/setup/sweep.global.ts",
  testDir: "./tests",
  timeout: 30000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Retried only on the stand's errors (above); a pass on that retry is listed as the stand's hiccup, not unstable.
  // Smoke never retries.
  retries: retriesOnStandErrors(process.env.CI ? vocabulary.retryOn.ci : vocabulary.retryOn.machine),
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    // First: takes .env's secrets out of traces and attachments before any report copies them.
    ["./src/reporting/secret-scrub.reporter.ts"],
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    [
      "./src/reporting/readable-allure.reporter.ts",
      {
        resultsDir: path.join(__dirname, "reports", "allure", "results"),
        detail: false,
        suiteTitle: false,
      },
    ],
  ],
  expect: {
    timeout: 10000,
  },
  use: {
    headless: true,
    viewport: { width: 1280, height: 720 },
    ignoreHTTPSErrors: true,
    actionTimeout: 10000,
    navigationTimeout: 15000,
    screenshot: "only-on-failure",
    // Each step's aria snapshot too: trace:read says what the step changed on the page (scripts/agent/trace-read.mjs).
    trace: { mode: "retain-on-failure", snapshots: { dom: true, aria: true }, screenshots: true, sources: true },
    video: "retain-on-failure",
  },
  projects: platforms().flatMap((app, _, all) => projectsOf(app, all)),
});
