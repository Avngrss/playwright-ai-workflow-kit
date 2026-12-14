/**
 * The installer and whose each file is — `npm run kit:test`. Each install runs the real installer from this
 * checkout into a fresh temporary folder (--yes --no-install), so nothing reaches the network or npm.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ownerOf } from "../ownership.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// The git commands of a test report to no listener of this machine: a global git config may send each command's
// trace2 events to a daemon (trace2.eventtarget, e.g. an AI-usage tracker) that reads the repository after the command
// ends — under load still holding the temp folder open when the test removes it (EBUSY on Windows).
for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
const INSTALLER = path.join(KIT, "bin", "install.mjs");
const tracked = spawnSync("git", ["ls-files"], { cwd: KIT, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: KIT, encoding: "utf8" }).stdout.trim();

function tempFolder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const install = (cwd, ...args) => spawnSync(process.execPath, [INSTALLER, ...args, "--yes", "--no-install"], { cwd, encoding: "utf8" });
const filesIn = (dir, from = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(full, from) : [path.relative(from, full).split(path.sep).join("/")];
  });

test("whose a file is: the kit's own, an agent's copy, the project's, or the kit's to update", () => {
  for (const file of ["bin/install.mjs", "bin/test/install.test.mjs", "LICENSE", ".github/workflows/playwright.yml", "ci/gitlab/gitlab-ci.yml", "packs/python/scripts/pack/python.mjs"]) assert.equal(ownerOf(file), "none", file);
  for (const file of [".cursor/rules/plans.mdc", ".cursor/commands/plan.md", ".claude/skills/plan/SKILL.md", ".claude/agents/reviewer.md", ".mcp.json", ".claude/settings.json", ".cursor/hooks.json"]) {
    assert.equal(ownerOf(file), "copy", file);
  }
  for (const file of ["specs/project-map.md", "specs/known-bugs.md", ".env.example", "agents/agents.json", "package.json", ".gitignore"]) assert.equal(ownerOf(file), "project", file);
  for (const file of ["agents/rules/plans.md", "agents/permissions.json", "scripts/gate/check.mjs", "src/setup/platforms.ts", "tests/smoke/sign-in.smoke.spec.ts", "playwright.config.ts", "docs/workflow.md"]) {
    assert.equal(ownerOf(file), "kit", file);
  }
});

test("every file the kit tracks has an owner, and the kit's own stay out of a project", (t) => {
  const dir = tempFolder(t);
  const result = install(dir, ".", "--agent", "claude", "--ci", "none");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const installed = new Set(filesIn(dir));
  for (const file of tracked) {
    const owner = ownerOf(file);
    assert.ok(["none", "copy", "project", "kit"].includes(owner), file);
    if (owner === "none") assert.ok(!installed.has(file), `${file} is the kit's own, not a project's`);
  }
});

test("an install records the kit it came from and keeps only the chosen agent's copies", (t) => {
  const dir = tempFolder(t);
  const result = install(dir, "qa", "--agent", "claude", "--ci", "none");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "qa", "package.json"), "utf8"));
  assert.deepEqual(pkg.playwrightAiKit, { version: JSON.parse(fs.readFileSync(path.join(KIT, "package.json"), "utf8")).version, commit: head });
  assert.equal(pkg.scripts["kit:test"], undefined);
  for (const key of ["bin", "files", "repository"]) assert.equal(pkg[key], undefined, key);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "qa", "agents", "agents.json"), "utf8")).agents, ["claude"]);
  assert.ok(fs.existsSync(path.join(dir, "qa", ".claude", "skills", "plan", "SKILL.md")));
  assert.ok(!fs.existsSync(path.join(dir, "qa", ".cursor")));
});

test("a folder of the project's own stops the install before a file is written", (t) => {
  const dir = tempFolder(t);
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "app.py"), "print('mine')\n");
  const result = install(dir, ".", "--agent", "cursor", "--ci", "none");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /already has what the kit would write \(.*src\//);
  assert.deepEqual(filesIn(dir), ["src/app.py"]);
});

test("an install for GitHub Copilot: its instructions, rules by file, skills and command skills, reviewer, hook and MCP", (t) => {
  const dir = tempFolder(t);
  const result = install(dir, ".", "--agent", "copilot", "--ci", "none");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const read = (file) => fs.readFileSync(path.join(dir, file), "utf8");
  assert.match(read(".github/copilot-instructions.md"), /^<!-- Generated by npm run agents:sync from agents\/notes\/copilot\.md, agents\/rules\/00-project-map\.md/);
  assert.match(read(".github/copilot-instructions.md"), /^# GitHub Copilot in this kit$/m);
  assert.match(read(".github/instructions/plans.instructions.md"), /^applyTo: "specs\/\*\*"$/m);
  assert.ok(!fs.existsSync(path.join(dir, ".github/instructions/02-guardrails.instructions.md")), "an always-on rule is in copilot-instructions.md, not by file");
  for (const skill of ["setup", "plan", "implement", "verify", "heal", "triage", "coverage", "escaped-bugs"]) assert.match(read(`.github/skills/${skill}/SKILL.md`), new RegExp(`^name: ${skill}$`, "m"), skill);
  assert.match(read(".github/agents/reviewer.agent.md"), /^name: reviewer$/m);
  assert.equal(JSON.parse(read(".github/hooks/playwright-ai-kit.json")).hooks.agentStop[0].command, "node scripts/agent/stop-check.mjs --agent copilot");
  assert.equal(JSON.parse(read(".mcp.json")).mcpServers.playwright.type, "stdio");
  for (const other of [".claude", ".cursor"]) assert.ok(!fs.existsSync(path.join(dir, other)), other);
});

test("a fresh Python test home passes its own gate — the pack's smokes and fixtures included", async (t) => {
  const { pythonCommand } = await import(pathToFileURL(path.join(KIT, "packs", "python", "scripts", "pack", "python", "reader.mjs")).href);
  if (!pythonCommand(KIT)) return t.skip("no Python 3.9+ on this machine (set AQA_PYTHON)");
  const dir = tempFolder(t);
  const result = install(dir, ".", "--agent", "claude", "--ci", "github", "--language", "python");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const gate = spawnSync(process.execPath, [path.join("scripts", "gate", "check.mjs")], { cwd: dir, encoding: "utf8", env: { ...process.env, AQA_BASE_BRANCH: "" } });
  assert.equal(gate.status, 0, gate.stdout + gate.stderr);
});

test("--language python: the Python pack in place of the TypeScript one, the language recorded", (t) => {
  const dir = tempFolder(t);
  const result = install(dir, ".", "--agent", "claude", "--ci", "github", "--language", "python");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  assert.equal(pkg.kit.language, "python");
  assert.equal(pkg.devDependencies["@playwright/test"], undefined, "the TypeScript pack's packages are gone");
  assert.ok(pkg.devDependencies.allure, "core's packages stay");
  assert.ok(fs.existsSync(path.join(dir, "scripts", "pack", "python.mjs")));
  for (const gone of ["src/reporting/run-summary.ts", "src/fixtures/test.ts", "playwright.config.ts", "tsconfig.json", "scripts/pack/ts.mjs", "scripts/pack/ts", "tests/smoke/sign-in.smoke.spec.ts"]) assert.ok(!fs.existsSync(path.join(dir, gone)), `${gone} is the TypeScript pack's`);
  assert.ok(!fs.existsSync(path.join(dir, "packs")) && !fs.existsSync(path.join(dir, "ci")), "packs/ and their CI templates stay in the kit");
  assert.ok(fs.existsSync(path.join(dir, "scripts", "gate", "check.mjs")) && fs.existsSync(path.join(dir, ".claude", "rules", "plans.md")), "core and the agents' copies are there");
  assert.match(fs.readFileSync(path.join(dir, ".github", "workflows", "playwright.yml"), "utf8"), /Playwright Python CI/, "the CI template of its language");
  assert.deepEqual(fs.readdirSync(path.join(dir, "src"), { recursive: true }).filter((file) => file.endsWith(".ts")), [], "no TypeScript left in src/");
  assert.ok(["conftest.py", "pyproject.toml", "src/fixtures/test.py", "scripts/pack/python/read_source.py"].every((file) => fs.existsSync(path.join(dir, file))), "the Python pack's own files");
  assert.equal(pkg.devDependencies.pyright, "1.1.414", "the Python pack's own package (its type check)");
  assert.match(fs.readFileSync(path.join(dir, ".gitignore"), "utf8"), /^\.venv\/$[\s\S]*^__pycache__\/$/m, "the venv and Python's caches stay out of git");
  // The pack lists its own smoke (the stand's, the accounts'); the type check without node_modules (no npm install here) says what to do.
  const list = spawnSync(process.execPath, [path.join("scripts", "pack", "cli.mjs"), "list", "--json"], { cwd: dir, encoding: "utf8" });
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(JSON.parse(list.stdout).files.map(({ file }) => file).sort(), ["tests/smoke/sign_in_smoke_test.py", "tests/smoke/stand_smoke_test.py"]);
  const typecheck = spawnSync(process.execPath, [path.join("scripts", "pack", "cli.mjs"), "typecheck"], { cwd: dir, encoding: "utf8" });
  assert.match(typecheck.stderr, /pyright is not installed — npm install/);
});

test("kit:use -- python in a TypeScript home with no tests of its own: the Python pack in, the TypeScript one out, a changed file kept", (t) => {
  const dir = tempFolder(t);
  assert.equal(install(dir, ".", "--agent", "cursor", "--ci", "none").status, 0);
  fs.appendFileSync(path.join(dir, "src", "setup", "platforms.ts"), "\n// ours\n");
  const use = spawnSync(process.execPath, [path.join("scripts", "agent", "kit-use.mjs"), "python", "--from", KIT], { cwd: dir, encoding: "utf8" });
  assert.equal(use.status, 0, use.stderr || use.stdout);
  assert.match(use.stdout, /this test home is python now/);
  assert.match(use.stdout, /! src\/setup\/platforms\.ts — yours, changed: left as it is/);
  assert.match(use.stdout, /Next: npm install/);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  assert.deepEqual([pkg.kit.language, pkg.devDependencies["@playwright/test"], Boolean(pkg.devDependencies.pyright)], ["python", undefined, true]);
  assert.ok(!fs.existsSync(path.join(dir, "playwright.config.ts")) && fs.existsSync(path.join(dir, "conftest.py")));
  assert.ok(fs.readFileSync(path.join(dir, ".cursor", "rules", "specs.mdc"), "utf8").includes("_test.py"), "the agents' copies in Python words");
  const again = spawnSync(process.execPath, [path.join("scripts", "agent", "kit-use.mjs"), "python", "--from", KIT], { cwd: dir, encoding: "utf8" });
  assert.match(again.stdout, /python already — nothing to do/);
});

test("kit:use refuses in a test home that has tests of its own", (t) => {
  const dir = tempFolder(t);
  assert.equal(install(dir, ".", "--agent", "claude", "--ci", "none").status, 0);
  const spec = path.join(dir, "tests", "ui", "shop", "cart", "basket", "basket.ui.spec.ts");
  fs.mkdirSync(path.dirname(spec), { recursive: true });
  fs.writeFileSync(spec, 'import { test } from "src/fixtures/shop/test";\n\ntest("Adds an item", { tag: ["@regression"] }, async () => {});\n');
  const use = spawnSync(process.execPath, [path.join("scripts", "agent", "kit-use.mjs"), "python", "--from", KIT], { cwd: dir, encoding: "utf8" });
  assert.equal(use.status, 1, use.stdout);
  assert.match(use.stderr, /this test home has tests \(tests\/ui\/shop\/cart\/basket\/basket\.ui\.spec\.ts\)/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).kit.language, "ts", "nothing changed");
  assert.ok(fs.existsSync(path.join(dir, "playwright.config.ts")));
});
