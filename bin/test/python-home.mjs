/**
 * The kit's Python tests' shared pieces (not a test file): a venv with pytest and the pack's packages under the OS
 * temp folder (made once, reused), and a small Python test home in a folder of its own — the pack's src/ and plugin,
 * core's causes.json, a root conftest with the plugin alone and pytest's settings without the browser's options
 * (pytest-playwright and allure-pytest are not in this venv; the support code's own packages are). Beside it, a venv as a
 * test home's .venv has it — every package of the pack's pyproject.toml — for the type check and a run with a browser.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// The run summary's Next line links the CI run when it runs in one (CI_JOB_URL, GITHUB_RUN_ID): the kit's Python tests
// read the local form, so they hold the same words on a machine and in the kit's own CI.
for (const name of ["CI_JOB_URL", "GITHUB_RUN_ID"]) delete process.env[name];
export const PACK = path.join(KIT, "packs", "python");
const VENV = path.join(os.tmpdir(), "playwright-ai-kit-python-pack-venv");
// The plugin's and the support code's own (pytest-repeat: --repeat-each): Playwright (no browser needed but for the local sign-in app), pydantic,
// Pillow + pixelmatch (the visual checkpoint), Babel + tzdata (dates and numbers as shown), datamodel-code-generator (api:types).
// Python Playwright pinned to the Node one's exact version: a patch release may move the browser build (1.66.1 →
// Chromium 1260 while Node 1.66.0 installs 1259), and the local sign-in app's test runs the build the kit's CI installs
// with npx — a newer Python Playwright would find no browser there.
// The kit's own @playwright/test (playwright-core may be another package's prerelease build of the same minor, which pip cannot read).
const NODE_PLAYWRIGHT = JSON.parse(fs.readFileSync(path.join(KIT, "node_modules", "@playwright", "test", "package.json"), "utf8")).version.replace(/-.*$/, "");
const PACKAGES = ["pytest", "pytest-rerunfailures", "pytest-repeat>=0.9.3", `playwright==${NODE_PLAYWRIGHT}`, "pydantic>=2.9", "Pillow>=10.4", "pixelmatch>=0.3", "babel>=2.14", "tzdata>=2024.1", "datamodel-code-generator>=0.107,<0.108"];

const LOCK_STALE_MS = 15 * 60_000;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const pythonIn = (venv) => path.join(venv, process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");

/**
 * The venv's python, or why it cannot be made; `python` = [command, ...args] of a Python on this machine. node --test
 * runs test files in parallel, so the venv is made under a lock: one process builds it (venv, then pip), the others
 * wait and take it whole — never a venv whose python exists before its pip and packages do.
 */
export function pytestVenv(python) {
  // A venv made for another Node Playwright (the kit upgraded) is made again: its Python Playwright wants another browser build.
  return sharedVenv(python, VENV, PACKAGES, "pytest, pytest_rerunfailures, pytest_repeat, playwright, pydantic, PIL, pixelmatch, babel, tzdata, datamodel_code_generator");
}

/** The pack's packages as a test home installs them (pyproject.toml's dev list), Playwright pinned as above. */
function homePackages() {
  const pyproject = fs.readFileSync(path.join(PACK, "pyproject.toml"), "utf8").replace(/\r\n/g, "\n");
  const dev = /^dev = \[\n([\s\S]*?)^\]/m.exec(pyproject)?.[1] ?? "";
  return [...dev.matchAll(/^\s*"([^"]+)",/gm)].map(([, spec]) => (/^playwright[<>=!~ ]/.test(spec) ? `playwright==${NODE_PLAYWRIGHT}` : spec));
}

/**
 * A venv holding every package a test home's .venv holds (pytest-playwright, allure-pytest, pytest-xdist … beside the
 * support code's): the type check reads the pack with them, and a run of the pack's own fixtures needs them.
 */
export function homeVenv(python) {
  return sharedVenv(
    python,
    path.join(os.tmpdir(), "playwright-ai-kit-python-home-venv"),
    homePackages(),
    "pytest, pytest_playwright, allure, allure_pytest, xdist, pytest_rerunfailures, pytest_repeat, playwright, pydantic, PIL, pixelmatch, babel, tzdata, datamodel_code_generator",
  );
}

function sharedVenv(python, VENV, PACKAGES, imports) {
  const venvPython = pythonIn(VENV);
  const LOCK = `${VENV}.lock`;
  const check = `import ${imports}; from importlib.metadata import version; assert version("playwright") == "${NODE_PLAYWRIGHT}"`;
  const ready = () => fs.existsSync(venvPython) && spawnSync(venvPython, ["-c", check], { stdio: "ignore" }).status === 0;
  if (ready()) return { python: venvPython };
  for (;;) {
    try {
      fs.mkdirSync(LOCK);
      break;
    } catch {
      if (ready()) return { python: venvPython };
      // A lock a killed process left: taken over once it is older than any build.
      try {
        if (Date.now() - fs.statSync(LOCK).mtimeMs > LOCK_STALE_MS) fs.rmSync(LOCK, { recursive: true, force: true });
      } catch {
        // Gone in between: the builder finished.
      }
      pause(500);
    }
  }
  try {
    if (ready()) return { python: venvPython };
    const [command, ...args] = python;
    // A venv a killed build left half made (no pip, missing packages) is made again, not patched.
    fs.rmSync(VENV, { recursive: true, force: true });
    const made = spawnSync(command, [...args, "-m", "venv", VENV], { encoding: "utf8", timeout: 120_000 });
    if (made.status !== 0) return { why: `could not make a venv: ${made.stderr}` };
    const pip = spawnSync(venvPython, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", ...PACKAGES], { encoding: "utf8", timeout: 300_000 });
    return ready() ? { python: venvPython } : { why: `pip install ${PACKAGES.join(" ")} failed (offline?): ${pip.stderr || pip.error?.message}` };
  } finally {
    fs.rmSync(LOCK, { recursive: true, force: true });
  }
}

const SETTINGS = `[tool.pytest.ini_options]
addopts = ["--import-mode=importlib", "--continue-on-collection-errors", "-p", "no:cacheprovider"]
pythonpath = ["."]
testpaths = ["tests"]
python_files = ["*_test.py"]
python_classes = ["Test"]
python_functions = ["test_"]
`;

/** A Python test home in a new temp folder: the pack's src/, the plugin's conftest, causes.json, pytest's settings. */
export function pythonHome(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.cpSync(path.join(PACK, "src"), path.join(dir, "src"), { recursive: true });
  fs.mkdirSync(path.join(dir, "scripts", "report"), { recursive: true });
  fs.copyFileSync(path.join(KIT, "scripts", "report", "causes.json"), path.join(dir, "scripts", "report", "causes.json"));
  fs.writeFileSync(path.join(dir, "conftest.py"), 'pytest_plugins = ["src.reporting.plugin"]\n');
  fs.writeFileSync(path.join(dir, "pyproject.toml"), SETTINGS);
  return dir;
}
