/**
 * agents/ and the language pack's texts read as one (scripts/agent/agents-sync.mjs) — `npm run kit:test`. A marker the
 * pack has no section for, a section no marker takes and a rule's globs the pack does not give stop the sync loudly,
 * never a copy with a hole; a stale copy fails --check.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SYNC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "agent", "agents-sync.mjs");
const RULE = ["---", "description: {{pack:description}}", "globs: {{pack:globs}}", "---", "", "# Cart", "", "{{pack:checks}}", ""].join("\n");
const PACK = ["<!-- pack:description -->", "The cart's tests", "<!-- pack:checks -->", "Check the total.", ""].join("\n");

function home(t, { rule = RULE, pack = PACK, globs = { cart: "tests/**" } } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-agents-sync-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  put("package.json", '{ "name": "home", "kit": { "language": "ts" } }\n');
  put("agents/agents.json", '{ "agents": ["claude"] }\n');
  put("agents/rules/cart.md", rule);
  put("scripts/pack/ts/agents/rules/cart.md", pack);
  put("scripts/pack/ts/agents/globs.json", JSON.stringify(globs));
  return { dir, put, sync: (...args) => spawnSync(process.execPath, [SYNC, ...args], { cwd: dir, encoding: "utf8" }) };
}

test("the texts meet: the copy carries the pack's words and globs; a stale copy fails --check", (t) => {
  const { dir, put, sync } = home(t);
  assert.equal(sync().status, 0);
  const copy = fs.readFileSync(path.join(dir, ".claude/rules/cart.md"), "utf8");
  assert.match(copy, /Check the total\./);
  assert.match(copy, /- "tests\/\*\*"/);
  assert.equal(sync("--check").status, 0);
  put("scripts/pack/ts/agents/rules/cart.md", PACK.replace("Check the total.", "Check the total and the delivery."));
  const stale = sync("--check");
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /\.claude\/rules\/cart\.md — differs/);
});

test("a marker with no section, a section with no marker, globs the pack does not give: loud, nothing written", (t) => {
  const { dir, sync } = home(t, { rule: RULE.replace("{{pack:checks}}", "{{pack:chekcs}}"), globs: { basket: "tests/**" } });
  const result = sync();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /agents\/rules\/cart\.md — \{\{pack:chekcs\}\} has no <!-- pack:chekcs --> section/);
  assert.match(result.stderr, /scripts\/pack\/ts\/agents\/rules\/cart\.md — <!-- pack:checks --> has no \{\{pack:checks\}\} marker/);
  assert.match(result.stderr, /agents\/rules\/cart\.md — globs: \{\{pack:globs\}\} has no "cart" entry/);
  assert.match(result.stderr, /globs\.json — "basket" names no rule/);
  assert.equal(fs.existsSync(path.join(dir, ".claude")), false);
  assert.equal(sync("--check").status, 1);
});

test("a Python home's copies: every marker filled from the Python pack's texts, no TypeScript left in its rules", (t) => {
  const kit = path.resolve(path.dirname(SYNC), "..", "..");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-agents-sync-python-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(kit, "agents"), path.join(dir, "agents"), { recursive: true });
  fs.writeFileSync(path.join(dir, "agents", "agents.json"), '{ "agents": ["cursor", "claude", "copilot"] }\n');
  fs.cpSync(path.join(kit, "packs", "python", "scripts", "pack", "python", "agents"), path.join(dir, "scripts", "pack", "python", "agents"), { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), '{ "name": "home", "kit": { "language": "python" } }\n');
  const result = spawnSync(process.execPath, [SYNC], { cwd: dir, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const filesUnder = (folder) => (fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)) : []);
  const copies = [".claude", ".cursor", ".github"].flatMap((folder) => filesUnder(path.join(dir, folder)));
  assert.ok(copies.length > 20, "the copies are written");
  for (const copy of copies) assert.doesNotMatch(fs.readFileSync(copy, "utf8"), /\{\{pack:/, `${path.relative(dir, copy)} keeps a marker`);
  for (const rule of filesUnder(path.join(dir, ".claude", "rules"))) {
    assert.doesNotMatch(fs.readFileSync(rule, "utf8"), /\bawait |\.spec\.ts\b|test\.step\(|\bconst /, `${path.relative(dir, rule)} reads as TypeScript`);
  }
});
