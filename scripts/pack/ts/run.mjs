/**
 * The TypeScript pack's runner glue (scripts/pack/contracts.md §Runs): core says WHAT to run as a selection — layers,
 * apps, tags in and out, browsers, a feature folder, the last run's failures — and this file says it to Playwright.
 * Also the browser builds Playwright needs, its list of the last run's failures, the type check and the data sweep.
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();

// ── The selection, as Playwright arguments ─────────────────────────────────────────────────────────────
/**
 * A selection as Playwright's arguments: each layer's and browser's projects (`--project=ui*`, or `ui:<app>` per app
 * asked), `--grep` the tags it needs, `--grep-invert` those it leaves out, a feature folder as a path filter
 * (tests/<api|ui>/<app>/<area>/<feature>/ — anchored at the feature level, so an app or area folder of the same name
 * does not match), `--last-failed`.
 */
export function argsOf({ layers = [], browsers = [], apps, tags = [], exclude = [], feature, lastFailed, shuffle } = {}) {
  const projectsOf = (kinds) => (apps?.length ? apps.flatMap((app) => kinds.map((kind) => `--project=${kind}:${app}`)) : kinds.map((kind) => `--project=${kind}*`));
  const sep = "[\\\\/]";
  const folder = "[^\\\\/]+";
  return [
    ...projectsOf(layers),
    ...projectsOf(browsers),
    ...(feature ? [`${sep}tests${sep}(?:api|ui)${sep}${folder}${sep}${folder}${sep}${feature}${sep}`] : []),
    ...(tags.length ? ["--grep", tags.join("|")] : []),
    ...(exclude.length ? ["--grep-invert", exclude.join("|")] : []),
    ...(lastFailed ? ["--last-failed"] : []),
    ...(shuffle ? [`--shuffle=${shuffle}`] : []),
  ];
}

const quote = (value) => `"${String(value).replace(/"/g, '\\"')}"`;

function playwright(args, env = process.env) {
  const command = ["npx", "playwright", "test", ...args.map(quote), "--pass-with-no-tests"].join(" ");
  return spawnSync(command, { stdio: "inherit", shell: true, env }).status ?? 1;
}

/**
 * One run; its exit status. `selection` (argsOf), or `locations` (`file:line`) in `projects`; `workers`, `retries`;
 * `secondPass` — the stand's second pass: no dependencies, its own output and HTML report folders, so the first
 * pass's traces and report stay; `env` added to the process's; `extra` — the person's own Playwright options, last.
 */
export function runTests({ selection, locations = [], projects = [], workers, retries, secondPass = false, env = {}, extra = [] } = {}) {
  preferOsCacheOverSandbox();
  const args = [
    ...projects.map((project) => `--project=${project}`),
    ...locations,
    ...(selection ? argsOf(selection) : []),
    ...(workers !== undefined ? [`--workers=${workers}`] : []),
    ...(retries !== undefined ? [`--retries=${retries}`] : []),
    ...(secondPass ? ["--no-deps", `--output=${path.join(ROOT, "test-results", "second-pass")}`] : []),
    ...extra,
  ];
  const second = secondPass ? { PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(ROOT, "playwright-report", "second-pass") } : {};
  return playwright(args, { ...process.env, ...second, ...env });
}

// ── The last run's failures: Playwright's own list, test-results/.last-run.json ──────────────────────────
const LAST_RUN = path.join(ROOT, "test-results", ".last-run.json");

/** How many tests the last run failed or left unrun; 0 without a list. */
export function lastFailed() {
  try {
    return JSON.parse(fs.readFileSync(LAST_RUN, "utf8")).failedTests?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Tests the second pass passed leave the list (npm run test:failed). */
export function dropFromLastFailed(ids) {
  try {
    const last = JSON.parse(fs.readFileSync(LAST_RUN, "utf8"));
    const failedTests = (last.failedTests ?? []).filter((id) => !ids.includes(id));
    fs.writeFileSync(LAST_RUN, JSON.stringify({ ...last, status: failedTests.length ? last.status : "passed", failedTests }, null, 2));
  } catch {
    // No list kept (another output folder): nothing to keep in step.
  }
}

// ── The browser: the exact Chromium build this Playwright version runs (playwright-core's browsers.json), not any
// Chromium — an older build from another project would fail the first run with "Executable doesn't exist". ──────

/** Where Playwright keeps its browsers — by its own rule: PLAYWRIGHT_BROWSERS_PATH ("0" = inside node_modules), else the OS cache. */
function browsersDirectory() {
  const set = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (set === "0") return path.join(ROOT, "node_modules", "playwright-core", ".local-browsers");
  if (set) return set;
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "ms-playwright");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  return path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "ms-playwright");
}

/** The folders of the builds this Playwright runs (`chromium-1248`, `chromium_headless_shell-1248`); undefined when it cannot tell. */
function requiredFolders() {
  try {
    const core = path.dirname(createRequire(path.join(ROOT, "package.json")).resolve("playwright-core/package.json"));
    const { browsers } = JSON.parse(fs.readFileSync(path.join(core, "browsers.json"), "utf8"));
    return browsers
      .filter((browser) => browser.name === "chromium" || browser.name === "chromium-headless-shell")
      .map((browser) => `${browser.name.replace(/-/g, "_")}-${browser.revision}`);
  } catch {
    return undefined;
  }
}

/** What is missing in the browsers directory — empty when this Playwright's Chromium is there. */
function missingChromium() {
  const present = fs.existsSync(browsersDirectory()) ? fs.readdirSync(browsersDirectory()) : [];
  const required = requiredFolders();
  if (required) return required.filter((folder) => !present.includes(folder));
  // Playwright not installed yet (or its list unreadable): any Chromium will do until it is.
  return present.some((entry) => entry.startsWith("chromium-") || entry.startsWith("chromium_headless_shell-")) ? [] : ["chromium"];
}

/**
 * An agent's sandbox (Cursor's) points PLAYWRIGHT_BROWSERS_PATH at an empty Temp\cursor-sandbox-cache folder, so an
 * install there would download Chromium again on every npm install. When this Playwright's Chromium is in the OS
 * cache and not in that folder, the OS cache's is used; when the OS cache lacks it too, the sandbox folder stays.
 */
function preferOsCacheOverSandbox() {
  const set = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!set?.includes("cursor-sandbox-cache") || !missingChromium().length) return;
  delete process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (missingChromium().length) process.env.PLAYWRIGHT_BROWSERS_PATH = set;
}

const skipDownload = () => process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD === "1" || process.env.CI === "true";

/**
 * The browsers a run needs, installed when missing (CI and PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 install them their own
 * way): this Playwright's Chromium, and with `others` Firefox and WebKit (`playwright install` skips what is there).
 * `postinstall`: the kit fetched as the installer's package (npx) has no Playwright of its own, so nothing then.
 * `check`: install nothing — { ready, line } says what is there.
 */
export function ensureBrowsers({ others = false, check = false, postinstall = false } = {}) {
  preferOsCacheOverSandbox();
  if (check) {
    const missing = missingChromium();
    return { ready: !missing.length, line: missing.length ? `missing: ${missing.join(", ")}` : `ready: ${(requiredFolders() ?? ["chromium"]).join(", ")}` };
  }
  if (postinstall && !fs.existsSync(path.join(ROOT, "node_modules", "@playwright", "test"))) return undefined;
  if (skipDownload()) return undefined;
  const missing = missingChromium();
  if (missing.length) {
    const found = fs.existsSync(browsersDirectory()) ? fs.readdirSync(browsersDirectory()).filter((entry) => entry.startsWith("chromium")) : [];
    const another = found.length ? ` (found: ${found.join(", ")} — another Playwright version's builds)` : "";
    console.info(`Playwright needs ${missing.join(", ")} in ${browsersDirectory()}${another}. Installing...`);
    execSync("npx playwright install chromium", { cwd: ROOT, stdio: "inherit" });
    const still = missingChromium();
    if (still.length) {
      console.error(`Playwright Chromium is still missing after install (${still.join(", ")}). Run manually: npm run browsers:install`);
      process.exit(1);
    }
  }
  if (others) execSync("npx playwright install firefox webkit", { cwd: ROOT, stdio: "inherit" });
  return undefined;
}

/** `npm run browsers:install[:all]`: Chromium, or every browser — installed whatever is there; exit status. */
export function installBrowsers({ all = false, extra = [] } = {}) {
  preferOsCacheOverSandbox();
  return spawnSync(["npx", "playwright", "install", ...(all ? [] : ["chromium"]), ...extra.map(quote)].join(" "), { cwd: ROOT, stdio: "inherit", shell: true }).status ?? 1;
}

// ── The type check and the data sweep ───────────────────────────────────────────────────────────────────
const withLocalBins = () => {
  // Windows names it Path: the same key written again, never a second one.
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  return { ...process.env, [key]: `${path.join(ROOT, "node_modules", ".bin")}${path.delimiter}${process.env[key] ?? ""}` };
};

/** `npm run typecheck`: tsc --noEmit; exit status. */
export function typecheck(extra = []) {
  return spawnSync(["tsc", "--noEmit", ...extra.map(quote)].join(" "), { cwd: ROOT, stdio: "inherit", shell: true, env: withLocalBins() }).status ?? 1;
}

/** `npm run data:sweep`: the global setup's sweep alone (src/setup/sweep.global.ts) — no test runs; exit status. */
export function dataSweep(extra = []) {
  return spawnSync(["npx", "playwright", "test", "--grep", "@data-sweep-only", "--pass-with-no-tests", "--reporter=null", ...extra.map(quote)].join(" "), { cwd: ROOT, stdio: "inherit", shell: true }).status ?? 1;
}

/**
 * `npm run stand:find`: Playwright with src/setup/stand-find.config.ts — the search (AQA_STAND_FIND in `env`) as its only
 * global setup, no test, no sweep, no report; { status, output }.
 */
export function standFind({ env = {} } = {}) {
  const cli = createRequire(path.join(ROOT, "package.json")).resolve("@playwright/test/cli");
  const config = path.join(ROOT, "src", "setup", "stand-find.config.ts");
  const run = spawnSync(process.execPath, [cli, "test", "-c", config, "--pass-with-no-tests"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
  return { status: run.status ?? 1, output: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}
