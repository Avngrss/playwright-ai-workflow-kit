/**
 * `--update` end to end — `npm run kit:test`. A temporary copy of this kit is version A; a test home is installed
 * from it and changed the way a team changes one; the kit then moves to version B and the test home is updated
 * from it. Nothing reaches the network or npm (--no-install; the kit's git is local).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// The git commands of a test report to no listener of this machine: a global git config may send each command's
// trace2 events to a daemon (trace2.eventtarget, e.g. an AI-usage tracker) that reads the repository after the command
// ends — under load still holding the temp folder open when the test removes it (EBUSY on Windows).
for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
const run = (cwd, command, args) => spawnSync(command, args, { cwd, encoding: "utf8" });
const git = (cwd, ...args) => {
  const result = run(cwd, "git", ["-c", "user.name=kit-test", "-c", "user.email=kit-test@example.com", ...args]);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

/** A kit of its own: this checkout's files as they are now (the installer included), committed as version A. */
function kitCopy(dir) {
  const kit = path.join(dir, "kit");
  git(dir, "clone", "--quiet", "--local", KIT, kit);
  for (const file of run(KIT, "git", ["ls-files", "--cached", "--others", "--exclude-standard", "bin"]).stdout.split("\n").filter(Boolean)) {
    fs.mkdirSync(path.dirname(path.join(kit, file)), { recursive: true });
    fs.copyFileSync(path.join(KIT, file), path.join(kit, file));
  }
  git(kit, "add", "-A");
  git(kit, "commit", "--quiet", "--allow-empty", "-m", "version A");
  return kit;
}

const edit = (root, file, change) => {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, change(fs.existsSync(full) ? fs.readFileSync(full, "utf8") : ""));
};
const read = (root, file) => (fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), "utf8") : undefined);
const update = (kit, home, ...args) => run(path.dirname(home), process.execPath, [path.join(kit, "bin", "install.mjs"), "--update", home, "--no-install", ...args]);

test("--update: untouched kit files take B, yours stay with B beside them, the project's own are never replaced", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const kit = kitCopy(dir);
  const home = path.join(dir, "project", "qa");
  fs.mkdirSync(path.dirname(home));
  const installed = run(path.dirname(home), process.execPath, [path.join(kit, "bin", "install.mjs"), "qa", "--agent", "claude", "--ci", "none", "--yes", "--no-install"]);
  assert.equal(installed.status, 0, installed.stderr || installed.stdout);
  const versionA = git(kit, "rev-parse", "HEAD");

  // The team's changes in its test home.
  edit(home, "docs/workflow.md", (text) => `${text}\nOur team's note.\n`);
  edit(home, "src/setup/platforms.ts", (text) => `${text}\n// our tweak\n`);
  edit(home, "tests/ui/shop/cart/cart.ui.spec.ts", () => "// our test\n");
  edit(home, "specs/project-map.md", (text) => `${text}\n| shop | shop-web | UI | \`UI_BASE_URL\` | — | ours |\n`);

  // Version B of the kit.
  edit(kit, "agents/rules/plans.md", (text) => `${text}\nA rule of version B.\n`);
  edit(kit, "docs/workflow.md", (text) => `${text}\nA doc line of version B.\n`);
  edit(kit, "scripts/agent/new-tool.mjs", () => "// new in version B\n");
  fs.rmSync(path.join(kit, "docs", "security-data-handling.md"));
  edit(kit, "specs/project-map.md", (text) => `${text}\n<!-- a map field of version B -->\n`);
  edit(kit, ".gitignore", (text) => `${text}\nversion-b-cache/\n`);
  edit(kit, "package.json", (text) => {
    const pkg = JSON.parse(text);
    pkg.scripts["b:tool"] = "node scripts/agent/new-tool.mjs";
    return `${JSON.stringify(pkg, null, 2)}\n`;
  });
  git(kit, "add", "-A");
  git(kit, "commit", "--quiet", "-m", "version B");
  const versionB = git(kit, "rev-parse", "HEAD");

  const before = fs.readFileSync(path.join(home, "docs", "workflow.md"), "utf8");
  const dry = update(kit, home, "--dry-run");
  assert.equal(dry.status, 0, dry.stderr || dry.stdout);
  assert.match(dry.stdout, /1 replaced · 1 added · 1 removed · 1 beside yours \(\.kit-new\) · 1 yours kept/);
  assert.equal(read(home, "docs/workflow.md"), before, "--dry-run changes nothing");
  assert.ok(!read(home, "scripts/agent/new-tool.mjs"));

  const updated = update(kit, home, "--yes");
  assert.equal(updated.status, 0, updated.stderr || updated.stdout);
  // The kit's, untouched by the team: version B.
  assert.match(read(home, "agents/rules/plans.md"), /A rule of version B\./);
  assert.match(read(home, ".claude/rules/plans.md"), /A rule of version B\./, "the agent's copy written again");
  assert.equal(read(home, "scripts/agent/new-tool.mjs"), "// new in version B\n");
  assert.ok(!read(home, "docs/security-data-handling.md"));
  // Changed by both: the team's stays, B beside it.
  assert.match(read(home, "docs/workflow.md"), /Our team's note\./);
  assert.doesNotMatch(read(home, "docs/workflow.md"), /version B/);
  assert.match(read(home, "docs/workflow.md.kit-new"), /A doc line of version B\./);
  // Changed by the team only: kept, nothing beside it.
  assert.match(read(home, "src/setup/platforms.ts"), /our tweak/);
  assert.ok(!read(home, "src/setup/platforms.ts.kit-new"));
  // The project's own: never replaced; a changed template's new version beside it.
  assert.equal(read(home, "tests/ui/shop/cart/cart.ui.spec.ts"), "// our test\n");
  assert.match(read(home, "specs/project-map.md"), /\| ours \|/);
  assert.doesNotMatch(read(home, "specs/project-map.md"), /version B/);
  assert.match(read(home, "specs/project-map.md.kit-new"), /a map field of version B/);
  // package.json and .gitignore merged; the record moves to B.
  const pkg = JSON.parse(read(home, "package.json"));
  assert.equal(pkg.scripts["b:tool"], "node scripts/agent/new-tool.mjs");
  assert.equal(pkg.scripts["kit:test"], undefined);
  assert.equal(pkg.playwrightAiKit.commit, versionB);
  assert.notEqual(versionA, versionB);
  assert.match(read(home, ".gitignore"), /^version-b-cache\/$/m);

  const again = update(kit, home, "--yes");
  assert.equal(again.status, 0, again.stderr || again.stdout);
  assert.match(again.stdout, /nothing to update/);
});

test("--update of a test home that recorded its version only finds the commit it came from by its files", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const kit = kitCopy(dir);
  // The kit moves on before this test home is installed: the version's tag would not be its commit.
  edit(kit, "docs/getting-started.md", (text) => `${text}\nBetween two versions.\n`);
  git(kit, "commit", "--quiet", "-am", "between the tags");
  const home = path.join(dir, "home");
  const installed = run(dir, process.execPath, [path.join(kit, "bin", "install.mjs"), "home", "--agent", "cursor", "--ci", "none", "--yes", "--no-install"]);
  assert.equal(installed.status, 0, installed.stderr || installed.stdout);
  edit(home, "package.json", (text) => `${JSON.stringify({ ...JSON.parse(text), playwrightAiKit: "1.3.0" }, null, 2)}\n`);
  edit(home, "docs/workflow.md", (text) => `${text}\nOur note.\n`);
  edit(kit, "docs/getting-started.md", (text) => `${text}\nVersion B.\n`);
  git(kit, "commit", "--quiet", "-am", "version B");

  const updated = update(kit, home, "--yes");
  assert.equal(updated.status, 0, updated.stderr || updated.stdout);
  // getting-started replaced (with the tag as its base it would read as changed here, and stay); workflow is ours.
  assert.match(updated.stdout, /1 replaced · 0 added · 0 removed · 0 beside yours \(\.kit-new\) · 1 yours kept/);
  assert.match(updated.stdout, /docs\/workflow\.md — yours is changed; the kit did not change it/);
  assert.match(read(home, "docs/getting-started.md"), /Version B\./);
  assert.match(read(home, "docs/workflow.md"), /Our note\./);
  assert.equal(JSON.parse(read(home, "package.json")).playwrightAiKit.commit, git(kit, "rev-parse", "HEAD"));
});

test("--update in a folder the kit did not install stops before a change", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "package.json"), '{ "name": "not-a-kit" }\n');
  const result = run(dir, process.execPath, [path.join(KIT, "bin", "install.mjs"), "--update", "--yes", "--no-install"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /is not a test home the kit installed/);
  assert.equal(fs.readFileSync(path.join(dir, "package.json"), "utf8"), '{ "name": "not-a-kit" }\n');
});

test("--update of a 1.8.0 home: the files the core/pack split moved leave it, a changed one stays and is named; it stays a TypeScript home", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // The home as the 1.8.0 installer left it: the kit's files at its commit, the kit's own ones aside. A shallow clone
  // holds no such commit — said plainly instead of failing on git (CI checks out the whole history: kit.yml).
  if (spawnSync("git", ["cat-file", "-e", "26f04eb^{commit}"], { cwd: KIT }).status !== 0) {
    t.skip("needs the kit's history: 1.8.0's commit 26f04eb is not in this clone (git fetch --unshallow)");
    return;
  }
  const release = git(KIT, "rev-parse", "26f04eb");
  const home = path.join(dir, "home");
  fs.mkdirSync(home);
  const archive = spawnSync("git", ["archive", release], { cwd: KIT, maxBuffer: 256 * 1024 * 1024 });
  assert.equal(spawnSync("tar", ["-x", "-C", home], { input: archive.stdout }).status, 0);
  for (const own of ["bin", "LICENSE", ".github", "ci"]) fs.rmSync(path.join(home, own), { recursive: true, force: true });
  edit(home, "package.json", (text) => `${JSON.stringify({ ...JSON.parse(text), playwrightAiKit: { version: "1.8.0", commit: release } }, null, 2)}\n`);
  edit(home, "scripts/gate/models.mjs", (text) => `${text}\n// our change\n`);
  edit(home, "agents/rules/ui.md", (text) => `${text}\nOur own line.\n`);

  const updated = update(KIT, home, "--yes");
  assert.equal(updated.status, 0, updated.stderr || updated.stdout);
  for (const moved of ["scripts/gate/patterns.mjs", "scripts/gate/reading.mjs", "src/reporting/report-categories.mjs"]) {
    assert.equal(read(home, moved), undefined, `${moved} moved in the kit`);
  }
  // The home's changes are its own: kept, one line each saying where the code lives now.
  assert.match(read(home, "scripts/gate/models.mjs"), /\/\/ our change/);
  assert.match(read(home, "agents/rules/ui.md"), /Our own line\./);
  assert.match(updated.stdout, /^ {2}- scripts\/gate\/models\.mjs — yours is changed, so kept — its code lives in scripts\/pack\/ts\/gate\/models\.mjs now; the kit no longer uses this file$/m);
  assert.match(updated.stdout, /^ {2}- agents\/rules\/ui\.md — yours is changed, so kept — its code lives in scripts\/pack\/ts\/agents\/rules\/ui\.md now; yours still stands in for it/m);
  for (const now of ["scripts/pack/ts/gate/models.mjs", "scripts/pack/ts/agents/rules/ui.md", "scripts/report/report-categories.mjs", "scripts/pack/ts.files", "playwright.config.ts"]) assert.ok(read(home, now) !== undefined, `${now} is there`);
  assert.equal(read(home, "packs/python/scripts/pack/python.mjs"), undefined, "packs/ stay in the kit");
  assert.equal(read(home, ".claude/rules/ui.md")?.includes("Page Objects and components"), true, "the agents' copies written from the merged texts");
  assert.equal(read(home, ".claude/rules/api.md")?.includes("{{pack:"), false, "every pack marker filled");
});

test("--update of a Python home: its pack's files as a Python home has them, yours kept, pyright and its CI moved on, no TypeScript brought back", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const kit = kitCopy(dir);
  // Version A: an older Python pack — another pyright.
  const manifest = "packs/python/scripts/pack/python.files";
  const pyright = /^devDependency: pyright@(.+)$/m.exec(read(kit, manifest))[1];
  edit(kit, manifest, (text) => text.replace(/^devDependency: pyright@.+$/m, "devDependency: pyright@1.1.400"));
  git(kit, "commit", "--quiet", "-am", "version A");
  const project = path.join(dir, "project");
  fs.mkdirSync(project);
  git(project, "init", "--quiet");
  const installed = run(project, process.execPath, [path.join(kit, "bin", "install.mjs"), "qa", "--agent", "claude", "--ci", "github", "--language", "python", "--yes", "--no-install"]);
  assert.equal(installed.status, 0, installed.stderr || installed.stdout);
  const home = path.join(project, "qa");
  assert.equal(JSON.parse(read(home, "package.json")).devDependencies.pyright, "1.1.400");

  // The team's change to a pack file.
  edit(home, "src/setup/platforms.py", (text) => `${text}\n# our tweak\n`);
  // Version B: the Python pack moves on (a file, a new one, the one the team changed, pyright, its CI); the TypeScript pack too.
  edit(kit, "packs/python/src/setup/network.py", (text) => `${text}\n# version B\n`);
  edit(kit, "packs/python/src/setup/new_piece.py", () => '"""New in version B."""\n');
  edit(kit, "packs/python/src/setup/platforms.py", (text) => `${text}\n# version B\n`);
  edit(kit, manifest, (text) => text.replace(/^devDependency: pyright@.+$/m, `devDependency: pyright@${pyright}`));
  edit(kit, "packs/python/ci/github/playwright.yml", (text) => `${text}\n# version B\n`);
  edit(kit, "src/setup/platforms.ts", (text) => `${text}\n// version B\n`);
  git(kit, "add", "-A");
  git(kit, "commit", "--quiet", "-m", "version B");

  const updated = update(kit, home, "--yes");
  assert.equal(updated.status, 0, updated.stderr || updated.stdout);
  // Replaced: network.py and the pack's manifest (its pyright line).
  assert.match(updated.stdout, /2 replaced · 1 added · 0 removed · 1 beside yours \(\.kit-new\) · 0 yours kept/);
  assert.match(read(home, "src/setup/network.py"), /# version B/);
  assert.equal(read(home, "src/setup/new_piece.py"), '"""New in version B."""\n');
  assert.match(read(home, "src/setup/platforms.py"), /# our tweak/);
  assert.match(read(home, "src/setup/platforms.py.kit-new"), /# version B/);
  assert.equal(read(home, "src/setup/platforms.ts"), undefined, "the TypeScript pack stays out of a Python home");
  assert.equal(read(home, "packs/python/src/setup/network.py"), undefined, "packs/ stay in the kit");
  const pkg = JSON.parse(read(home, "package.json"));
  assert.equal(pkg.devDependencies.pyright, pyright, "the Python pack's own package moved on");
  assert.equal(pkg.devDependencies["@playwright/test"], undefined, "no TypeScript package brought back");
  assert.match(read(project, ".github/workflows/playwright.yml"), /Playwright Python CI[\s\S]*# version B/, "the Python CI the installer wrote, replaced");
});

test("--update of a 2.2.0 Python home: its own lock (npm install wrote it) is never offered the kit's TypeScript lock", (t) => {
  // A shallow clone holds no 2.2.0 — said plainly instead of failing on git (CI checks out the whole history: kit.yml).
  if (spawnSync("git", ["cat-file", "-e", "v2.2.0^{commit}"], { cwd: KIT }).status !== 0) {
    t.skip("needs the kit's history: the tag v2.2.0 is not in this clone (git fetch --tags)");
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-upgrade-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // The 2.2.0 installer, as npx ran it: the kit at its tag.
  const kit = path.join(dir, "kit");
  git(dir, "clone", "--quiet", "--local", KIT, kit);
  git(kit, "checkout", "--quiet", "v2.2.0");
  const project = path.join(dir, "project");
  fs.mkdirSync(project);
  git(project, "init", "--quiet");
  const installed = run(project, process.execPath, [path.join(kit, "bin", "install.mjs"), "qa", "--agent", "claude", "--ci", "none", "--language", "python", "--yes", "--no-install"]);
  assert.equal(installed.status, 0, installed.stderr || installed.stdout);
  const home = path.join(project, "qa");
  // npm install in the home writes its lock from its package.json: no TypeScript packages in it.
  const pkg = JSON.parse(read(home, "package.json"));
  const lock = `${JSON.stringify({ name: pkg.name, lockfileVersion: 3, requires: true, packages: { "": { name: pkg.name, devDependencies: pkg.devDependencies } } }, null, 2)}\n`;
  fs.writeFileSync(path.join(home, "package-lock.json"), lock);

  const updated = update(KIT, home, "--yes");
  assert.equal(updated.status, 0, updated.stderr || updated.stdout);
  assert.equal(read(home, "package-lock.json.kit-new"), undefined, "no TypeScript lock beside the home's");
  assert.equal(read(home, "package-lock.json"), lock, "the home's lock stays for npm install to write again");
  assert.doesNotMatch(updated.stdout, /package-lock\.json/);
  assert.equal(read(home, "playwright.config.ts"), undefined, "it stays a Python home");
});
