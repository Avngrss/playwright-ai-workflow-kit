/**
 * `npm run verify -- … --fresh-role <role>` (scripts/agent/fresh-roles.mjs) — `npm run kit:test`: a role's saved
 * sign-in files move aside and come back when the run did not write them again — also when the process ends on a red
 * run; a file written again keeps its old copy aside; a refusal written meanwhile keeps them aside; a refusal file and
 * another role's files never move; an older .aside is kept under its date.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { moveAside, settleAside } from "../../scripts/agent/fresh-roles.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FILES = ["shop.manager.shop.example.com.session.json", "shop.manager.shop.example.com.api.json", "shop.manager.shop.example.com.refresh.json"];
const KEPT = ["shop.manager.shop.example.com.failed.json", "shop.customer.shop.example.com.session.json"];

function stateHome(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-fresh-roles-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "state"));
  for (const name of [...FILES, ...KEPT]) fs.writeFileSync(path.join(dir, "state", name), "{}");
  return dir;
}
const names = (dir) => fs.readdirSync(path.join(dir, "state")).sort();

test("moved aside, then back when the run did not write them; a file written again keeps its old copy aside", (t) => {
  const dir = stateHome(t);
  const moved = moveAside(dir, ["shop"], ["manager", "member"]);
  assert.deepEqual(moved.moved.sort(), FILES.map((name) => `state/${name}`).sort());
  assert.deepEqual(moved.none, ["member"]);
  assert.deepEqual(names(dir), [...KEPT, ...FILES.map((name) => `${name}.aside`)].sort(), "the refusal and another role's session stay");
  // The run signed the role in anew: its session written again; the api and refresh files not.
  fs.writeFileSync(path.join(dir, "state", FILES[0]), '{"new":true}');
  const settled = settleAside();
  assert.deepEqual(settled.renewed, [`state/${FILES[0]}`]);
  assert.deepEqual(settled.back.sort(), FILES.slice(1).map((name) => `state/${name}`).sort());
  assert.deepEqual(names(dir), [...KEPT, ...FILES, `${FILES[0]}.aside`].sort());
  assert.deepEqual(settleAside(), {}, "settled once");

  // A second fresh run: the older .aside is kept under its date, never overwritten.
  const again = moveAside(dir, ["shop"], ["manager"]);
  assert.equal(again.kept.length, 1);
  assert.match(again.kept[0], new RegExp(`^state/${FILES[0].replace(/\./g, "\\.")}\\.aside-\\d{12}$`));
  settleAside();
});

test("a refusal written during the run keeps the files aside", (t) => {
  const dir = stateHome(t);
  moveAside(dir, ["shop"], ["manager"]);
  const refusal = path.join(dir, "state", KEPT[0]);
  fs.writeFileSync(refusal, '{"refused":true}');
  // A file system's time can be coarser than the clock: the refusal may carry a time from before the move.
  const before = new Date(Date.now() - 60_000);
  fs.utimesSync(refusal, before, before);
  assert.deepEqual(settleAside().back, []);
  assert.ok(FILES.every((name) => fs.existsSync(path.join(dir, "state", `${name}.aside`))));
});

test("a process that ends on a red run puts the files back on its way out", (t) => {
  const dir = stateHome(t);
  const module = pathToFileURL(path.join(KIT, "scripts", "agent", "fresh-roles.mjs")).href;
  const code = `import { moveAside } from ${JSON.stringify(module)}; moveAside(process.cwd(), ["shop"], ["manager"]); process.exit(1);`;
  const done = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: dir, encoding: "utf8" });
  assert.equal(done.status, 1, done.stderr);
  assert.deepEqual(names(dir), [...KEPT, ...FILES].sort());
});
