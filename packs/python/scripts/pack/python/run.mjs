/**
 * The Python pack's runner glue (scripts/pack/contracts.md §Runs): core says WHAT to run as a selection — layers,
 * apps, tags in and out, browsers, a feature folder, the last run's failures — and this file says it to pytest
 * through the kit's plugin (src/reporting/plugin.py: `--aqa-project`, `--aqa-tags`, `--aqa-exclude`, `--aqa-feature`,
 * `--aqa-at`, `--aqa-retries`, `--aqa-dead-apps`; always with `=`, pytest reads a bare `@…` as a file of arguments).
 * Also the test home's .venv (npm install builds it), the browser builds Python Playwright needs, the last run's
 * failures (pytest's own cache), the type check (pyright) and the data sweep.
 *
 * Playwright waits for each app's stand smoke (smoke:<app>) before the app's other tests; pytest has no project
 * dependencies, so a run is two pytest sessions: the stand smoke of the apps the run touches first, then the rest — the
 * account checks (sign-in:<app>) among them, stopping nothing — the apps whose stand smoke failed passed as dead (their
 * tests are not run). The plugin writes one run summary for both (AQA_RUN_ID), and the run has one exit status.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();

/** The apps of specs/project-map.md §Apps and services — as core's scripts/run-tests.mjs reads them (it imports this pack). */
function appsOfMap() {
  const mapFile = path.join(ROOT, "specs", "project-map.md");
  const map = fs.existsSync(mapFile) ? fs.readFileSync(mapFile, "utf8").replace(/\r\n/g, "\n") : "";
  const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(map)?.[1] ?? "";
  const slugs = section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split("|")[1]?.trim())
    .filter((slug) => slug && slug !== "Platform" && slug !== "default" && !/^-+$/.test(slug));
  return [...new Set(slugs)];
}

const LAYER_KINDS = ["smoke", "sign-in", "api", "ui", "e2e"];
const BROWSER_KINDS = ["firefox", "webkit", "mobile"];
const NOT_SMOKE = ["sign-in", "api", "ui", "e2e", ...BROWSER_KINDS];
const MINIMUM = [3, 11];

// ── The selection, as pytest arguments ────────────────────────────────────────────────────────────────
/**
 * A selection as the plugin's options: each layer's and browser's projects (`--aqa-project=ui*`, or `ui:<app>` per
 * app asked), `--aqa-tags=` the tags it needs, `--aqa-exclude=` those it leaves out, a feature folder
 * (tests/<api|ui>/<app>/<area>/<feature>/ — an app or area folder of the same name does not match), the last run's
 * failures (`--aqa-last-failed`: the ids pytest's cache holds that are tests now — never everything, as `--lf` runs
 * when none of them is collected).
 */
export function argsOf({ layers = [], browsers = [], apps, tags = [], exclude = [], feature, lastFailed, shuffle } = {}) {
  const projectsOf = (kinds) => (apps?.length ? apps.flatMap((app) => kinds.map((kind) => `--aqa-project=${kind}:${app}`)) : kinds.map((kind) => `--aqa-project=${kind}*`));
  return [
    ...projectsOf(layers),
    ...projectsOf(browsers),
    ...(feature ? [`--aqa-feature=${feature}`] : []),
    ...(tags.length ? [`--aqa-tags=${tags.join("|")}`] : []),
    ...(exclude.length ? [`--aqa-exclude=${exclude.join("|")}`] : []),
    ...(lastFailed ? ["--aqa-last-failed"] : []),
    ...(shuffle ? [`--aqa-shuffle=${shuffle}`] : []),
  ];
}

const LOCATION = /^[^-].*\.py:\d+$/;
const valueOf = (args, at, name) => (args[at].includes("=") ? args[at].slice(name.length + 1) : args[at + 1]);

/**
 * The options of pytest, its plugins and the kit's plugin that take a value: given as `--name value` (or `-k value`),
 * the value is the next argument and stays with its option. `--name=value` and `-kvalue` are one argument already.
 */
const VALUE_OPTIONS = new Set([
  // pytest
  "-k", "-m", "-p", "-o", "-c", "-r", "-W", "--maxfail", "--deselect", "--ignore", "--ignore-glob", "--override-ini", "--rootdir", "--confcutdir", "--basetemp",
  "--tb", "--durations", "--durations-min", "--capture", "--color", "--import-mode", "--junitxml", "--junit-xml", "--log-level", "--log-cli-level", "--log-file",
  "--log-file-level", "--log-format", "--log-date-format", "--pythonwarnings", "--last-failed-no-failures", "--lfnf", "--config-file",
  // pytest-playwright, allure-pytest, pytest-repeat, pytest-xdist, pytest-rerunfailures
  "--browser", "--browser-channel", "--base-url", "--device", "--slowmo", "--tracing", "--video", "--screenshot", "--output", "--alluredir", "--count", "--repeat-scope",
  "-n", "--numprocesses", "--dist", "--maxprocesses", "--reruns", "--reruns-delay", "--only-rerun",
  // the kit's plugin
  "--aqa-tags", "--aqa-exclude", "--aqa-project", "--aqa-at", "--aqa-feature", "--aqa-dead-apps", "--aqa-retries", "--aqa-shuffle",
]);
/** The options that choose tests: the smoke's session never takes them (nor a path). */
const SELECTION = new Set(["-k", "-m", "--deselect", "--ignore", "--ignore-glob", "--lf", "--last-failed", "--aqa-tags", "--aqa-exclude", "--aqa-project", "--aqa-at", "--aqa-feature", "--aqa-last-failed"]);

/** pytest arguments as units: each option with its value (`["-k", "checkout"]`, `["--base-url=…"]`), each path alone. */
export function unitsOf(args = []) {
  const units = [];
  for (let at = 0; at < args.length; at += 1) {
    const arg = String(args[at]);
    if (VALUE_OPTIONS.has(arg) && at + 1 < args.length) {
      units.push([arg, String(args[at + 1])]);
      at += 1;
    } else units.push([arg]);
  }
  return units;
}

/** Whether a unit chooses tests: a path (or file:line), or a selection option in any of its forms (`-k x`, `-kx`, `--aqa-tags=x`). */
function selects([arg]) {
  if (!arg.startsWith("-")) return true;
  return SELECTION.has(arg.startsWith("--") ? arg.split("=")[0] : arg.slice(0, 2));
}

/**
 * The person's own options, as typed for Playwright, in pytest's words: `--retries`, `--workers` / `-j`, `--grep` / `-g`,
 * `--grep-invert`, `--project`, `--list`, `--update-snapshots` / `-u`, `--repeat-each` (pytest-repeat's `--count`), `<spec>:<line>`;
 * `--no-deps` drops the smoke's first session. The rest
 * (pytest's own: `-x`, `--headed`, `-k`, a spec path) pass as they are.
 */
export function translateExtra(extra = []) {
  const out = { args: [], locations: [], retries: undefined, workers: undefined, noDeps: false, list: false };
  for (let at = 0; at < extra.length; at += 1) {
    const arg = String(extra[at]);
    const takes = (name) => arg === name || arg.startsWith(`${name}=`);
    const value = (name) => {
      const found = valueOf(extra, at, name);
      if (!arg.includes("=")) at += 1;
      return found;
    };
    if (takes("--retries")) out.retries = Number(value("--retries"));
    else if (takes("--workers")) out.workers = value("--workers");
    else if (arg === "-j") out.workers = value("-j");
    else if (takes("--grep")) out.args.push(`--aqa-tags=${value("--grep")}`);
    else if (arg === "-g") out.args.push(`--aqa-tags=${value("-g")}`);
    else if (takes("--grep-invert")) out.args.push(`--aqa-exclude=${value("--grep-invert")}`);
    else if (takes("--project")) out.args.push(`--aqa-project=${value("--project")}`);
    else if (takes("--repeat-each")) out.args.push(`--count=${value("--repeat-each")}`);
    else if (arg === "--no-deps") out.noDeps = true;
    else if (arg === "--list") out.list = true;
    // Playwright's bare flag means "changed"; said with its value, so pytest never reads the next argument as one.
    else if (arg === "--update-snapshots" || arg === "-u") out.args.push("--update-snapshots=changed");
    else if (arg === "-n" || takes("--numprocesses")) out.workers = value(arg === "-n" ? "-n" : "--numprocesses");
    // An option's value stays with it, even one that reads like a spec's file:line.
    else if (VALUE_OPTIONS.has(arg) && at + 1 < extra.length) out.args.push(arg, String(value(arg)));
    else if (LOCATION.test(arg)) out.locations.push(arg);
    else out.args.push(arg);
  }
  return out;
}

/** Where the person's and core's `file[:line]` point: the files pytest collects, and `--aqa-at=` for each line. */
function locationArgs(locations) {
  const files = [...new Set(locations.map((location) => location.replace(/:\d+$/, "")))];
  const lines = locations.filter((location) => /:\d+$/.test(location)).map((location) => `--aqa-at=${location}`);
  return [...files, ...lines];
}

const workersArgs = (workers) => {
  const count = workers === undefined ? (process.env.CI ? "1" : "auto") : String(workers);
  return count === "1" || count === "0" ? ["-n", "0"] : ["-n", count, "--dist=loadgroup"];
};

/** The project kinds a selection runs: its layers and browsers, every kind when it names none. */
function kindsOf(selection = {}) {
  const kinds = [...(selection.layers ?? []), ...(selection.browsers ?? [])];
  return kinds.length ? kinds : [...LAYER_KINDS, ...BROWSER_KINDS];
}

/**
 * The run as pytest sessions: [{ args, smoke }] — the apps' stand smoke first when the run touches anything past
 * it (not on the second pass, nor with --no-deps), then the rest — the account checks too (auth:sign-in). Pure: what runTests runs, the kit's tests read.
 */
export function sessionsOf({ selection, locations = [], projects = [], workers, retries, secondPass = false, extra = [] } = {}) {
  const typed = translateExtra(extra);
  const where = [...locations, ...typed.locations];
  const common = [
    ...workersArgs(typed.workers ?? workers),
    ...((typed.retries ?? retries) !== undefined ? [`--aqa-retries=${typed.retries ?? retries}`] : []),
    ...(secondPass ? [`--output=${path.join("test-results", "second-pass")}`] : []),
  ];
  // The person's options, each with its value: those that choose tests (-k, -m, --deselect, a path) are the run's own;
  // the rest (-x, --headed, --browser-channel chrome, …) go to the smoke's session too.
  const notSelecting = unitsOf(typed.args)
    .filter((unit) => !selects(unit))
    .flat();
  if (typed.list) {
    return [{ args: ["--collect-only", "-q", ...projects.map((p) => `--aqa-project=${p}`), ...(selection ? argsOf(selection) : []), ...locationArgs(where), ...typed.args], smoke: false, list: true }];
  }
  const kinds = kindsOf(selection);
  const touchesMore = !projects.length && kinds.some((kind) => kind !== "smoke");
  const apps = selection?.apps?.length ? selection.apps : appsOfMap();
  const smokeFirst = touchesMore && !secondPass && !typed.noDeps;
  const smokeProjects = apps.length ? apps.map((app) => `--aqa-project=smoke:${app}`) : ["--aqa-project=smoke"];
  const sessions = [];
  if (smokeFirst) sessions.push({ args: [...common, ...smokeProjects, ...notSelecting, "tests/smoke"], smoke: true });
  // The second session: the selection without the smoke project (run first), or as asked.
  const rest = smokeFirst ? { ...(selection ?? {}), layers: kindsOf(selection).filter((kind) => LAYER_KINDS.includes(kind) && kind !== "smoke"), browsers: kindsOf(selection).filter((kind) => BROWSER_KINDS.includes(kind)) } : selection;
  const restArgs = rest ? argsOf(rest) : [];
  // The last failures with no layer named: every project past the smoke.
  if (smokeFirst && !restArgs.some((arg) => arg.startsWith("--aqa-project="))) restArgs.unshift(...NOT_SMOKE.map((kind) => `--aqa-project=${kind}*`));
  sessions.push({ args: [...common, ...projects.map((p) => `--aqa-project=${p}`), ...restArgs, ...locationArgs(where), ...typed.args], smoke: false });
  return sessions;
}

// ── The interpreter: the test home's .venv ────────────────────────────────────────────────────────────
const VENV = path.join(ROOT, ".venv");
export const venvPython = () => process.env.AQA_PYTHON || (process.platform === "win32" ? path.join(VENV, "Scripts", "python.exe") : path.join(VENV, "bin", "python"));
const PYTHON_ENV = { PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" };

/** The one line that says how to get Python, by OS. */
export function installPythonLine() {
  const how = process.platform === "win32" ? "winget install Python.Python.3.12" : process.platform === "darwin" ? "brew install python@3.12" : "sudo apt install python3 python3-venv";
  return `Python ${MINIMUM.join(".")}+ not found — install it (${how}), then npm install again: it builds .venv for the tests.`;
}

/** The Python that builds the venv: AQA_PYTHON, else `py -3` (Windows), python3, python — the first 3.11 or later. */
function basePython() {
  const check = `import sys; sys.exit(0 if sys.version_info >= (${MINIMUM.join(", ")}) else 1)`;
  const candidates = [...(process.env.AQA_PYTHON ? [[process.env.AQA_PYTHON]] : []), ...(process.platform === "win32" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]])];
  return candidates.find(([command, ...args]) => spawnSync(command, [...args, "-c", check], { stdio: "ignore", windowsHide: true }).status === 0);
}

const hasUv = () => spawnSync("uv", ["--version"], { stdio: "ignore", windowsHide: true }).status === 0;
const STAMP = path.join(VENV, ".aqa-installed");
const pyprojectHash = () => crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "pyproject.toml"))).digest("hex");

/** The dependencies pyproject.toml names — its own and the dev extra's (the home itself is never installed). */
function dependenciesOf(python) {
  const code = "import json, tomllib; p = tomllib.load(open('pyproject.toml', 'rb'))['project']; print(json.dumps(p.get('dependencies', []) + p.get('optional-dependencies', {}).get('dev', [])))";
  const done = spawnSync(python[0], [...python.slice(1), "-c", code], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  return done.status === 0 ? JSON.parse(done.stdout) : undefined;
}

/**
 * The test home's .venv with pyproject.toml's packages — made when missing, its packages installed again when
 * pyproject.toml changed since. uv when it is on PATH, else venv + pip. No Python: one line saying how to get it.
 * true when the venv is ready.
 */
export function ensureVenv({ quiet = false } = {}) {
  if (process.env.AQA_PYTHON) return true;
  const ready = fs.existsSync(venvPython()) && fs.existsSync(STAMP) && fs.readFileSync(STAMP, "utf8") === pyprojectHash();
  if (ready) return true;
  const base = basePython();
  if (!base) {
    console.log(installPythonLine());
    return false;
  }
  const uv = hasUv();
  const run = (command, args) => spawnSync(command, args, { cwd: ROOT, stdio: quiet ? "ignore" : "inherit", windowsHide: true, env: { ...process.env, ...PYTHON_ENV } }).status === 0;
  if (!fs.existsSync(venvPython())) {
    console.log(`Building the tests' Python environment (.venv, ${uv ? "uv" : "venv + pip"}) …`);
    const made = uv ? run("uv", ["venv", "--quiet", "--python", spawnSync(base[0], [...base.slice(1), "-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim(), VENV]) : run(base[0], [...base.slice(1), "-m", "venv", VENV]);
    if (!made) {
      console.log(`Could not build .venv — run it yourself: ${base.join(" ")} -m venv .venv`);
      return false;
    }
  }
  const packages = dependenciesOf(base) ?? dependenciesOf([venvPython()]);
  if (!packages) {
    console.log("Could not read pyproject.toml's dependencies (Python 3.11+ reads it)");
    return false;
  }
  console.log(`Installing the tests' Python packages (${packages.length}) …`);
  const installed = uv ? run("uv", ["pip", "install", "--quiet", "--python", venvPython(), ...packages]) : run(venvPython(), ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", ...packages]);
  if (!installed) {
    console.log(`Could not install the Python packages — run it yourself: ${path.relative(ROOT, venvPython())} -m pip install ${packages.map((p) => `"${p}"`).join(" ")}`);
    return false;
  }
  fs.writeFileSync(STAMP, pyprojectHash());
  return true;
}

function pytest(args, env = {}) {
  return spawnSync(venvPython(), ["-m", "pytest", ...args], { cwd: ROOT, stdio: "inherit", windowsHide: true, env: { ...process.env, ...PYTHON_ENV, ...env } }).status ?? 1;
}

/** pytest's "no tests collected" (5) is a pass here, as Playwright's --pass-with-no-tests. */
const passWithNoTests = (status) => (status === 5 ? 0 : status);

/** The apps whose stand smoke failed in this run (the run summary's results; the account checks stop nothing). */
function deadApps() {
  try {
    const { results = [] } = JSON.parse(fs.readFileSync(path.join(ROOT, "reports", "run-summary.json"), "utf8"));
    return [...new Set(results.filter(({ project, status }) => String(project ?? "").split(":")[0] === "smoke" && status === "failed").map(({ app }) => app).filter(Boolean))];
  } catch {
    return [];
  }
}

/**
 * One run; its exit status. `selection` (argsOf), or `locations` (`file:line`) in `projects`; `workers`, `retries`;
 * `secondPass` — core's second pass for the stand's failures: no smoke first, its own output folder; `env` added to
 * the process's; `extra` — the person's own options, last.
 */
export function runTests(options = {}) {
  if (!fs.existsSync(venvPython())) {
    console.error(`No .venv in this test home — npm install builds it.${basePython() ? "" : ` ${installPythonLine()}`}`);
    return 1;
  }
  preferOsCacheOverSandbox();
  const sessions = sessionsOf(options);
  const env = { AQA_RUN_ID: `${Date.now()}-${process.pid}`, ...(options.env ?? {}) };
  if (!sessions[0]?.list) fs.rmSync(path.join(ROOT, "test-results", ...(options.secondPass ? ["second-pass"] : [])), { recursive: true, force: true, maxRetries: 3 });
  let status = 0;
  for (const [index, session] of sessions.entries()) {
    // After the smoke's own session: the apps whose stand smoke failed run none of their other tests.
    const dead = !session.smoke && sessions[0].smoke ? deadApps() : [];
    const done = passWithNoTests(pytest([...session.args, ...(dead.length ? [`--aqa-dead-apps=${dead.join(",")}`] : [])], { ...env, AQA_MORE_SESSIONS: index < sessions.length - 1 ? "1" : "" }));
    if (done !== 0 && status === 0) status = done;
  }
  return status;
}

// ── The last run's failures: pytest's own list, .pytest_cache/v/cache/lastfailed ─────────────────────
const LAST_FAILED = path.join(ROOT, ".pytest_cache", "v", "cache", "lastfailed");
const readLastFailed = () => {
  try {
    return JSON.parse(fs.readFileSync(LAST_FAILED, "utf8"));
  } catch {
    return {};
  }
};

/**
 * How many of the last run's failures are tests now; 0 without a list. pytest's cache keeps the ids of tests renamed
 * or deleted since: the plugin's `--aqa-last-failed` collects the ones still here (no test runs).
 */
export function lastFailed() {
  const ids = Object.keys(readLastFailed()).filter((id) => id.includes("::"));
  if (!ids.length || !fs.existsSync(venvPython())) return ids.length;
  const done = spawnSync(venvPython(), ["-m", "pytest", "--collect-only", "-q", "--aqa-last-failed"], { cwd: ROOT, encoding: "utf8", windowsHide: true, env: { ...process.env, ...PYTHON_ENV } });
  // 0 · 1 · 2 (a spec that does not load) · 5 (none collected): the list printed; anything else says nothing about it.
  if (![0, 1, 2, 5].includes(done.status)) return ids.length;
  return done.stdout.split(/\r?\n/).filter((line) => /^\S+\.py::\S/.test(line)).length;
}

/** Tests the second pass passed leave the list (npm run test:failed). */
export function dropFromLastFailed(ids) {
  const last = readLastFailed();
  if (!Object.keys(last).length) return;
  for (const id of ids) delete last[id];
  fs.writeFileSync(LAST_FAILED, JSON.stringify(last, null, 2));
}

// ── The browser: the exact build this Python Playwright runs (its driver's browsers.json) ───────────────
function browsersDirectory() {
  const set = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (set === "0") return path.join(playwrightPackage() ?? ROOT, ".local-browsers");
  if (set) return set;
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "ms-playwright");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  return path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "ms-playwright");
}

let packageDir;
/** The venv's Playwright driver package (playwright/driver/package), undefined before the venv has Playwright. */
function playwrightPackage() {
  if (packageDir !== undefined) return packageDir || undefined;
  const done = fs.existsSync(venvPython())
    ? spawnSync(venvPython(), ["-c", "import os, playwright; print(os.path.join(os.path.dirname(playwright.__file__), 'driver', 'package'))"], { encoding: "utf8", windowsHide: true })
    : { status: 1 };
  packageDir = done.status === 0 ? done.stdout.trim() : "";
  return packageDir || undefined;
}

/** The folders of the builds this Playwright runs (`chromium-1248`, …); undefined when it cannot tell. */
function requiredFolders(names = ["chromium", "chromium-headless-shell"]) {
  try {
    const { browsers } = JSON.parse(fs.readFileSync(path.join(playwrightPackage(), "browsers.json"), "utf8"));
    return browsers.filter((browser) => names.includes(browser.name)).map((browser) => `${browser.name.replace(/-/g, "_")}-${browser.revision}`);
  } catch {
    return undefined;
  }
}

function missingChromium() {
  const present = fs.existsSync(browsersDirectory()) ? fs.readdirSync(browsersDirectory()) : [];
  const required = requiredFolders();
  if (required) return required.filter((folder) => !present.includes(folder));
  return present.some((entry) => entry.startsWith("chromium-")) ? [] : ["chromium"];
}

/** An agent's sandbox (Cursor's) points PLAYWRIGHT_BROWSERS_PATH at an empty folder: the OS cache's build is used when it has it. */
function preferOsCacheOverSandbox() {
  const set = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!set?.includes("cursor-sandbox-cache") || !missingChromium().length) return;
  delete process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (missingChromium().length) process.env.PLAYWRIGHT_BROWSERS_PATH = set;
}

const skipDownload = () => process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD === "1" || process.env.CI === "true";
const playwrightInstall = (browsers) => spawnSync(venvPython(), ["-m", "playwright", "install", ...browsers], { cwd: ROOT, stdio: "inherit", windowsHide: true }).status ?? 1;

/**
 * The browsers a run needs, installed when missing (CI and PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 install them their own
 * way). `postinstall` (npm install): the .venv first. `check`: install nothing — { ready, line }.
 */
export function ensureBrowsers({ others = false, check = false, postinstall = false } = {}) {
  if (check) {
    if (!fs.existsSync(venvPython())) return { ready: false, line: `missing: .venv — npm install builds it${basePython() ? "" : `; ${installPythonLine()}`}` };
    preferOsCacheOverSandbox();
    const missing = missingChromium();
    return { ready: !missing.length, line: missing.length ? `missing: ${missing.join(", ")}` : `ready: ${(requiredFolders() ?? ["chromium"]).join(", ")}` };
  }
  if (postinstall) {
    // The kit fetched as the installer's package (npx) has no pyproject.toml: nothing then.
    if (!fs.existsSync(path.join(ROOT, "pyproject.toml")) || !ensureVenv()) return undefined;
    packageDir = undefined;
  } else if (!fs.existsSync(venvPython())) {
    console.error(`No .venv in this test home — npm install builds it.${basePython() ? "" : ` ${installPythonLine()}`}`);
    process.exit(1);
  }
  preferOsCacheOverSandbox();
  if (skipDownload()) return undefined;
  const missing = missingChromium();
  if (missing.length) {
    console.info(`Playwright needs ${missing.join(", ")} in ${browsersDirectory()}. Installing...`);
    playwrightInstall(["chromium"]);
    const still = missingChromium();
    if (still.length) {
      console.error(`Playwright Chromium is still missing after install (${still.join(", ")}). Run manually: npm run browsers:install`);
      if (!postinstall) process.exit(1);
    }
  }
  if (others) playwrightInstall(["firefox", "webkit"]);
  return undefined;
}

/** `npm run browsers:install[:all]`: Chromium, or every browser; exit status. */
export function installBrowsers({ all = false, extra = [] } = {}) {
  if (!fs.existsSync(venvPython())) {
    console.error("No .venv in this test home — npm install builds it.");
    return 1;
  }
  preferOsCacheOverSandbox();
  return playwrightInstall([...(all ? ["chromium", "firefox", "webkit"] : ["chromium"]), ...extra]);
}

// ── The type check, the runner's own list, the data sweep ─────────────────────────────────────────────
/** `npm run typecheck`: pyright (npm's, node_modules/.bin) on src/ and tests/ with the venv's packages; exit status. */
export function typecheck(extra = []) {
  const bin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "pyright.cmd" : "pyright");
  if (!fs.existsSync(bin)) {
    console.error("pyright is not installed — npm install (package.json devDependencies: pyright)");
    return 1;
  }
  return spawnSync(`"${bin}" ${extra.map((arg) => `"${arg}"`).join(" ")}`, { cwd: ROOT, stdio: "inherit", shell: true, windowsHide: true }).status ?? 1;
}

/** `npm run test:list` without --json: pytest's own list (--collect-only). */
export function printRunnerList(args = []) {
  if (!fs.existsSync(venvPython())) {
    console.error("No .venv in this test home — npm install builds it.");
    return 1;
  }
  const typed = translateExtra(args);
  return passWithNoTests(pytest(["--collect-only", "-q", ...locationArgs(typed.locations), ...typed.args]));
}

/** `npm run data:sweep`: src/setup/sweep_global.py — no test runs; exit status. */
export function dataSweep(extra = []) {
  if (!fs.existsSync(venvPython())) {
    console.error("No .venv in this test home — npm install builds it.");
    return 1;
  }
  return spawnSync(venvPython(), ["-m", "src.setup.sweep_global", ...extra], { cwd: ROOT, stdio: "inherit", windowsHide: true, env: { ...process.env, ...PYTHON_ENV } }).status ?? 1;
}

/** `npm run stand:find`: src/setup/stand_find.py with the search in `env` (AQA_STAND_FIND); { status, output }. */
export function standFind({ env = {} } = {}) {
  if (!fs.existsSync(venvPython())) return { status: 1, output: "No .venv in this test home — npm install builds it." };
  const run = spawnSync(venvPython(), ["-m", "src.setup.stand_find"], { cwd: ROOT, encoding: "utf8", windowsHide: true, env: { ...process.env, ...PYTHON_ENV, ...env } });
  return { status: run.status ?? 1, output: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}
