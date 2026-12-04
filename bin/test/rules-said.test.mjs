/**
 * What the gate refuses, said before writing — `npm run kit:test`. Every gate rule of core (scripts/gate/rules.mjs) and
 * of both packs (`gateRules`) has its line in its side's list (scripts/gate/said.mjs, the pack's `rulesSaid`), and no
 * list names a rule that is gone — the lists cannot drift from the rules; `npm run qa:rules -- <group>` prints core's
 * lines and the active pack's.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACK = path.join(KIT, "packs", "python", "scripts", "pack");
const load = (...parts) => import(pathToFileURL(path.join(...parts)).href);

const { coreRules } = await load(KIT, "scripts", "gate", "rules.mjs");
const { CORE_RULES_SAID, RULE_GROUPS } = await load(KIT, "scripts", "gate", "said.mjs");
const sides = {
  core: { rules: coreRules, said: CORE_RULES_SAID },
  ts: { rules: (await load(KIT, "scripts", "pack", "ts", "gate", "index.mjs")).gateRules, said: (await load(KIT, "scripts", "pack", "ts", "gate", "said.mjs")).rulesSaid },
  python: { rules: (await load(PACK, "python", "gate", "index.mjs")).gateRules, said: (await load(PACK, "python", "gate", "said.mjs")).rulesSaid },
};

for (const [side, { rules, said }] of Object.entries(sides)) {
  test(`every ${side} gate rule says what it refuses, in a group of qa:rules; no line for a rule that is gone`, () => {
    const names = rules.map(({ name }) => name);
    assert.deepEqual(names.filter((name) => !said[name]?.length), [], `${side} rules without a line in their said list`);
    assert.deepEqual(Object.keys(said).filter((name) => !names.includes(name)), [], `${side} said lines for no rule`);
    for (const [name, lines] of Object.entries(said)) {
      for (const line of lines) {
        assert.ok(RULE_GROUPS[line.group], `${side} ${name}: group "${line.group}" is not one of ${Object.keys(RULE_GROUPS).join(", ")}`);
        assert.ok(line.what?.trim() && line.how?.trim(), `${side} ${name}: a line says what it refuses and how it wants it`);
      }
    }
  });
}

test("both packs give their lines to core (pack.rulesSaid)", async () => {
  assert.equal((await load(KIT, "scripts", "pack", "ts.mjs")).default.rulesSaid, sides.ts.said);
  assert.equal((await load(PACK, "python.mjs")).default.rulesSaid, sides.python.said);
});

/** `check.mjs --rules …` in a test home of the language: its output and exit status. */
function rules(t, language, ...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kit-rules-said-${language}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "home", private: true, kit: { language } }));
  let scripts = path.join(KIT, "scripts");
  if (language === "python") {
    // A Python home holds core's scripts and the pack's beside them.
    scripts = path.join(dir, "scripts");
    fs.cpSync(path.join(KIT, "scripts"), scripts, { recursive: true });
    fs.cpSync(path.join(KIT, "packs", "python", "scripts"), scripts, { recursive: true });
  }
  const done = spawnSync(process.execPath, [path.join(scripts, "gate", "check.mjs"), "--rules", ...args], { cwd: dir, encoding: "utf8" });
  return { status: done.status, out: `${done.stdout}${done.stderr}` };
}

test("npm run qa:rules -- <group> prints core's lines and the active pack's; no group lists the groups", (t) => {
  const ts = rules(t, "ts", "spec");
  assert.equal(ts.status, 0, ts.out);
  assert.match(ts.out, /^- refuses a test with no scope tag → @regression, or a quarantine @wip \/ @flaky$/m);
  assert.match(ts.out, /^- refuses a test without a lock its plan's - Locks: line gives its case → /m);
  assert.match(ts.out, /^- refuses a spec that waits a fixed time \(waitForTimeout\) → wait for a state/m);
  assert.match(ts.out, /test\.use\(\{ session: "own" \}\)/);
  const python = rules(t, "python", "spec");
  assert.equal(python.status, 0, python.out);
  assert.match(python.out, /^- refuses a test with no scope tag → /m);
  assert.match(python.out, /@use\(session="own"\)/);
  assert.doesNotMatch(python.out, /test\.use\(/);
  const groups = rules(t, "ts");
  assert.equal(groups.status, 0);
  for (const group of Object.keys(RULE_GROUPS)) assert.match(groups.out, new RegExp(`^  ${group}\\s`, "m"));
  assert.equal(rules(t, "ts", "nothing").status, 2);
});
