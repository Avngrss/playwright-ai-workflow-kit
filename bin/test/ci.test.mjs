/**
 * The CI the installer writes for a kit in a folder of the repository — `npm run kit:test`: the kit's GitHub and
 * GitLab templates rendered for `qa`, read as text (the paths CI reads from the repository's root, the folder every
 * script runs in) and for the repository's root (as they are).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { githubWorkflow, gitlabCi } from "../kit.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const github = fs.readFileSync(path.join(KIT, ".github", "workflows", "playwright.yml"), "utf8");
const gitlab = fs.readFileSync(path.join(KIT, "ci", "gitlab", "gitlab-ci.yml"), "utf8");
const lines = (text, pattern) => text.split("\n").filter((line) => pattern.test(line));

test("GitHub for a kit in qa/: every run there, the cache's lock, the paths it reads from the root, the baselines job", () => {
  const ci = githubWorkflow(github, "qa");
  assert.match(ci, /^defaults:\n {2}run:\n {4}working-directory: qa\n/m);
  const setups = lines(ci, /uses: actions\/setup-node/).length;
  assert.equal(lines(ci, /cache-dependency-path: qa\/package-lock\.json$/).length, setups);
  for (const line of lines(ci, /^\s+path: /)) assert.match(line, /path: (qa\/|\|)/, line);
  for (const line of lines(ci, /hashFiles\(/)) for (const [, file] of line.matchAll(/'([^']+)'/g)) assert.ok(file.startsWith("qa/"), line);
  assert.match(ci, /^\s+qa\/reports\/run-summary\.md$/m);
  assert.match(ci, /^\s+path: qa\/tests\/\*\*\/\*-linux\.png$/m);
  assert.match(ci, /^\s+workflow_dispatch:$/m);
  assert.match(ci, /^# The tests live in qa\/ — installed by the Playwright AI Workflow Kit\.$/m);
});

test("GitHub at the root: the template as it is, its note, the baselines job only by hand", () => {
  const ci = githubWorkflow(github, "");
  assert.doesNotMatch(ci, /working-directory/);
  assert.match(ci, /^# The tests live at the repository's root/m);
  assert.match(ci, /if: github\.event_name == 'workflow_dispatch'/);
  assert.match(ci, /if: needs\.baseline\.outputs\.has_tests == 'true' && github\.event_name != 'workflow_dispatch'/);
  assert.match(ci, /--update-snapshots=\$\{\{ inputs\.baselines \}\}/);
  assert.match(ci, /permissions:\n\s+contents: write/);
});

test("GitLab for a kit in qa/: cd before each job's scripts (the secret scan stays at the root), its paths under qa/", () => {
  const ci = gitlabCi(gitlab, "qa");
  const scriptOf = (job, key) => new RegExp(`^${job.replace(/[.:]/g, "\\$&")}:\\n(?:(?!^\\S).*\\n)*?\\s+${key}:\\n\\s+- (.+)$`, "m").exec(ci)?.[1];
  assert.equal(scriptOf("baseline", "script"), "cd qa");
  assert.equal(scriptOf(".playwright-job", "before_script"), "cd qa");
  assert.equal(scriptOf(".playwright-job", "after_script"), "cd qa");
  assert.equal(scriptOf("gitleaks", "script"), "gitleaks detect --source . --verbose --redact");
  assert.match(ci, /^\s+dotenv: qa\/has-tests\.env$/m);
  assert.match(ci, /^\s+- \.npm\/$/m);
  assert.match(ci, /^\s+- qa\/node_modules\/$/m);
  assert.match(ci, /^\s+- qa\/tests\/\*\*\/\*-linux\.png$/m);
  assert.match(ci, /^test:visual-baselines:\n\s+extends: \.playwright-job\n\s+when: manual/m);
});

// ── The Python pack's templates (packs/python/ci/): the same jobs and npm contract, Python set up beside Node ──────
const pyGithub = fs.readFileSync(path.join(KIT, "packs", "python", "ci", "github", "playwright.yml"), "utf8");
const pyGitlab = fs.readFileSync(path.join(KIT, "packs", "python", "ci", "gitlab", "gitlab-ci.yml"), "utf8");
const npmRuns = (text) => [...new Set([...text.matchAll(/npm run ([\w:-]+)/g)].map(([, script]) => script))].sort();

test("Python templates: the TypeScript templates' npm scripts, the browsers and Python through the pack, no runner called past npm", () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(KIT, "package.json"), "utf8")).scripts;
  for (const text of [pyGithub, pyGitlab]) {
    for (const script of ["qa:gate", "test:list", "test:smoke", "test:regression", "test:visual", "test:cross-browser", "test:responsive", "allure:report", "browsers:install"]) {
      assert.ok(npmRuns(text).includes(script) || text.includes(`browsers: ${script}`) || text.includes(`BROWSERS: ${script}`), script);
    }
    for (const script of npmRuns(text)) assert.ok(scripts[script], `npm run ${script} is a script of the home`);
    assert.doesNotMatch(text, /npx playwright|PLACEHOLDER|requirements\.txt|\.spec\.ts/);
    assert.match(text, /_test\.py/, "feature tests detected by the Python file names");
    assert.match(text, /--with-deps/);
    assert.match(text, /--update-snapshots=/, "the visual baselines job");
  }
  assert.match(pyGithub, /uses: actions\/setup-python@v\d+\n\s+id: python\n\s+with:\n\s+python-version-file: pyproject\.toml/);
  assert.equal(lines(pyGithub, /uses: actions\/setup-python/).length, lines(pyGithub, /uses: actions\/setup-node/).length, "Python beside Node in every job");
  assert.match(pyGithub, /path: \.venv\n\s+key: venv-\$\{\{ runner\.os \}\}-\$\{\{ steps\.python\.outputs\.python-version \}\}-\$\{\{ hashFiles\('pyproject\.toml'\) \}\}/);
  assert.match(pyGithub, /uses: gitleaks\/gitleaks-action@v2/);
  assert.match(pyGitlab, /^gitleaks:$/m);
  assert.match(pyGitlab, /^test:visual-baselines:\n\s+extends: \.playwright-job\n\s+when: manual/m);
  assert.match(pyGitlab, /PIP_CACHE_DIR: "\$CI_PROJECT_DIR\/\.cache\/pip"/);
});

test("Python GitHub for a kit in qa/: runs there, setup-python's version file, the .venv cache and every path under qa/", () => {
  const ci = githubWorkflow(pyGithub, "qa");
  assert.match(ci, /^defaults:\n {2}run:\n {4}working-directory: qa\n/m);
  assert.equal(lines(ci, /python-version-file: qa\/pyproject\.toml$/).length, lines(ci, /uses: actions\/setup-python/).length);
  assert.equal(lines(ci, /cache-dependency-path: qa\/package-lock\.json$/).length, lines(ci, /uses: actions\/setup-node/).length);
  for (const line of lines(ci, /^\s+path: /)) assert.match(line, /path: (qa\/|\|)/, line);
  for (const line of lines(ci, /hashFiles\(/)) for (const [, file] of line.matchAll(/'([^']+)'/g)) assert.ok(file.startsWith("qa/"), line);
  assert.match(ci, /^\s+path: qa\/\.venv$/m);
  assert.match(ci, /^# The tests live in qa\/ — installed by the Playwright AI Workflow Kit\.$/m);
  assert.doesNotMatch(githubWorkflow(pyGithub, ""), /working-directory|qa\//);
});

test("Python GitLab for a kit in qa/: cd before each job's scripts, the home's .venv under qa/, npm's and pip's caches at the root", () => {
  const ci = gitlabCi(pyGitlab, "qa");
  const scriptOf = (job, key) => new RegExp(`^${job.replace(/[.:]/g, "\\$&")}:\\n(?:(?!^\\S).*\\n)*?\\s+${key}:\\n\\s+- (.+)$`, "m").exec(ci)?.[1];
  assert.equal(scriptOf("baseline", "script"), "cd qa");
  assert.equal(scriptOf(".playwright-job", "before_script"), "cd qa");
  assert.equal(scriptOf("gitleaks", "script"), "gitleaks detect --source . --verbose --redact");
  assert.match(ci, /^\s+dotenv: qa\/has-tests\.env$/m);
  assert.match(ci, /^\s+- \.npm\/$/m);
  assert.match(ci, /^\s+- \.cache\/pip\/$/m);
  assert.match(ci, /^\s+- qa\/\.venv\/$/m);
  assert.match(ci, /^\s+- qa\/node_modules\/$/m);
  assert.match(ci, /^\s+- qa\/tests\/\*\*\/\*-linux\.png$/m);
});
