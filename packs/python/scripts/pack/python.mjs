/**
 * The Python + pytest language pack — a SKELETON. It has the pack interface core loads (scripts/pack/contracts.md,
 * scripts/pack/index.mjs) so a test home can be switched to Python (`npm run kit:use -- python`, the installer's
 * `--language python`), and every member the Python pack has not filled yet says so instead of guessing: the test
 * lister, the runner, the gate rules, the type check, the hooks. The Python pack itself (pytest + pytest-playwright,
 * allure-pytest, a run-summary plugin) is the next piece of work.
 *
 * In the kit this file is packs/python/scripts/pack/python.mjs; in a Python test home, scripts/pack/python.mjs.
 */
export const language = "python";

// "list tests (how it will)" → "the Python pack does not list tests yet (how it will) — …".
const notYet = (what) => () => {
  const [verb, how] = what.split(/ (?=\()/);
  throw new Error(`the Python pack does not ${verb} yet${how ? ` ${how}` : ""} — scripts/pack/python.mjs is a skeleton (the kit's next version fills it in)`);
};

// What the Python pack will decide: where tests and support code live, a layer's file name, the one smoke file.
export const sourceDirs = ["tests", "src"];
export const layout = { specSuffix: (layer) => `_${layer}_test.py`, smokeFile: "sign_in_smoke_test.py", supportKinds: [] };

export const helpRows = {
  typecheck: { what: "not in the Python pack yet" },
  "api:types": { what: "not in the Python pack yet" },
};

export default {
  language,
  sourceDirs,
  layout,
  helpRows,
  // The gate's own rules for Python source: none yet; core's rules run on the test list once listTests exists.
  gateRules: [],
  sourceGroups: () => ({ support: [] }),
  listTests: notYet("list tests (a pytest collect plugin or an ast reader writes the test list)"),
  printRunnerList: notYet("list tests (pytest --collect-only)"),
  argsOf: notYet("turn a selection into pytest options"),
  runTests: notYet("run tests (pytest with allure-pytest and the run-summary plugin)"),
  lastFailed: () => 0,
  dropFromLastFailed: () => undefined,
  // npm install's postinstall asks for the browser: nothing to do in a Python home until the pack installs it itself.
  ensureBrowsers: ({ postinstall = false, check = false } = {}) => {
    if (postinstall) return undefined;
    if (check) return { ready: false, line: "the Python pack does not check browsers yet — playwright install chromium (in the venv)" };
    return notYet("install browsers (playwright install chromium in the venv)")();
  },
  installBrowsers: notYet("install browsers (playwright install chromium in the venv)"),
  typecheck: notYet("type-check (a type or lint step)"),
  dataSweep: notYet("sweep test data"),
  draftSpec: notYet("draft a test skeleton"),
  addApp: notYet("add an app's fixtures"),
  apiTypes: { fileOf: (app) => `src/api/clients/${app}/contract.py`, prepare: async () => "the Python pack does not write API types yet", write: notYet("write API types") },
};
