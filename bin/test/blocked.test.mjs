/**
 * The Blocked cases rechecked at once — `npm run kit:test`: `npm run blocked` lists every plan's Blocked lines, the
 * ones with a sign their reason changed first; `known-bugs close` and a run whose known bug looks fixed name the cases
 * waiting on that bug; a regression run names the lines that may lift; the gate wants a case Blocked on a bug to name
 * the known-bugs row that watches it.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blockedOn } from "../../scripts/agent/blocked-on.mjs";
import { blockedLines, shownLines } from "../../scripts/agent/blocked.mjs";
import { blockedMayLift, blockedOnFixedBugs } from "../../scripts/run-tests.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLAN = "specs/shop/reports/sales/sales.md";
const TEMPLATE = fs.readFileSync(path.join(KIT, "specs", "known-bugs.md"), "utf8").replace(/\r\n/g, "\n");

const notNow = (id, why) => `- ${id} Sales total · TMS: ${id} · Blocked since 2026-12-01 — ${why}`;
const planOf = (...lines) =>
  [
    "# Reports — Sales",
    "- Ticket: none",
    "- Cases: TC-102",
    "",
    "## Test cases",
    "",
    "### 1. TC-102 · Manager sees the total",
    "- Level: UI — the total on its page · Tag: @regression · Role: manager · TMS: TC-102",
    "- Status: ready to implement now",
    "",
    "## Not now",
    ...lines,
    "",
    "## Change log",
    "- 2026-12-01 — new plan — cases affected: none, new plan",
    "",
  ].join("\n");
const LINES = [
  notNow("TC-201", "the same as TC-102: the total is read there first · searched: none (no other way)"),
  notNow("TC-202", "step 3: the export is broken — unblocks: TC-101's bug fixed (known-bugs) · searched: SHOP-7; web/src/export.ts"),
  notNow("TC-203", "as TC-300: its report is made there · searched: none (made only there)"),
  notNow("TC-204", "no second stand with old data · searched: none (one stand)"),
];
const closed = "| TC-101 | UI | SHOP-7 | Export the report | 2026-11-20 | 2026-12-05 | fixed |";

function home(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-blocked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

test("npm run blocked: the lines with a sign first — a case block now, a test now, a closed known bug; the rest by plan", (t) => {
  const dir = home(t, { [PLAN]: planOf(...LINES), "specs/known-bugs.md": `${TEMPLATE.trimEnd()}\n\n| Test | Layer | Ticket | Fails at step | Since | Closed | How |\n|---|---|---|---|---|---|---|\n${closed}\n` });
  const lines = blockedLines(dir, { tested: new Set(["300"]) });
  const signs = Object.fromEntries(lines.map(({ title, signs }) => [title.split(" ")[0], signs]));
  assert.deepEqual(signs, {
    "TC-201": ["TC-102, which it waits on, is a case block now (ready to write)"],
    "TC-202": ["its known bug (TC-101) was closed 2026-12-05: fixed"],
    "TC-203": ["TC-300, which it waits on, has a test now"],
    "TC-204": [],
  });
  const shown = shownLines(lines).join("\n");
  assert.match(shown, /A sign the reason changed \(3\) — read these first:/);
  assert.match(shown, /No sign the script can see \(1\)[\s\S]*TC-204 Sales total · since 2026-12-01/);
  assert.deepEqual(shownLines([]), ["Blocked: none."]);
  // A known bug's row names the cases waiting on it by its case id or its ticket — never the line's own case.
  assert.deepEqual(blockedOn(dir, { test: "TC-101 · Export", ticket: "not filed" }).map(({ title }) => title), ["TC-202 Sales total"]);
  assert.deepEqual(blockedOn(dir, { test: "Some test", ticket: "SHOP-7" }).map(({ title }) => title), ["TC-202 Sales total"]);
  assert.deepEqual(blockedOn(dir, { test: "TC-10", ticket: "question: why" }), [], "TC-10 is not TC-101");
});

test("a case Blocked on a bug no known-bugs row watches: listed apart by npm run blocked and under a regression run", async (t) => {
  const unwatched = notNow("TC-205", "step 2: a possible bug hides the export · searched: SHOP-9; web/src/export.ts");
  const dir = home(t, { [PLAN]: planOf(LINES[3], unwatched), "specs/known-bugs.md": TEMPLATE });
  const lines = blockedLines(dir, { tested: new Set() });
  assert.deepEqual(lines.filter(({ unwatched }) => unwatched).map(({ title }) => title), ["TC-205 Sales total"]);
  const shown = shownLines(lines).join("\n");
  assert.match(shown, /Blocked on a bug no test watches \(1\)[^\n]*\n[\s\S]*TC-205 Sales total/);
  assert.doesNotMatch(shown.split("Blocked on a bug no test watches")[0], /TC-205/, "not among the rest");
  fs.mkdirSync(path.join(dir, "reports"), { recursive: true });
  fs.writeFileSync(path.join(dir, "reports", "run-summary.md"), "# Run\n");
  const log = t.mock.method(console, "log", () => {});
  assert.deepEqual(await blockedMayLift(dir, { listTests: () => ({ files: [] }) }), ["Blocked on a bug no test watches: 1 (TC-205) — no run retests it: the agent finds each ticket and reads its state (npm run blocked)"]);
  log.mock.restore();
});

test("known-bugs close names the Blocked cases waiting on the bug; a run whose known bug looks fixed lists them, a regression run the lines that may lift", async (t) => {
  const active = "| TC-101 | UI | SHOP-7 | Export the report | 2026-11-20 |";
  const dir = home(t, { [PLAN]: planOf(...LINES), "specs/known-bugs.md": TEMPLATE.replace("|---|---|---|---|---|\n", `|---|---|---|---|---|\n${active}\n`) });
  const close = spawnSync(process.execPath, [path.join(KIT, "scripts", "agent", "known-bugs.mjs"), "close", "TC-101", "--how", "fixed"], { cwd: dir, encoding: "utf8" });
  assert.equal(close.status, 0, close.stdout + close.stderr);
  assert.match(close.stdout, /waiting on it: 1 Blocked case\(s\)[^\n]*\n {2}TC-202 Sales total — specs\/shop\/reports\/sales\/sales\.md/);

  fs.mkdirSync(path.join(dir, "reports"), { recursive: true });
  fs.writeFileSync(path.join(dir, "reports", "run-summary.md"), "# Run\n");
  fs.writeFileSync(path.join(dir, "reports", "run-summary.json"), JSON.stringify({ tests: [{ title: "TC-101 · Export the report", verdict: "Known bug looks fixed — retest the ticket", ticket: "SHOP-7" }] }));
  const log = t.mock.method(console, "log", () => {});
  assert.deepEqual(await blockedOnFixedBugs(dir, 0), ["TC-202 Sales total — specs/shop/reports/sales/sales.md — waited on TC-101 (SHOP-7)"]);
  assert.deepEqual(await blockedMayLift(dir, { listTests: () => ({ files: [{ tests: [{ cases: [{ key: "300" }] }] }] }) }), ["3 (TC-201, TC-202, TC-203) — npm run blocked, then /blocked"]);
  log.mock.restore();
  const summary = fs.readFileSync(path.join(dir, "reports", "run-summary.md"), "utf8");
  assert.match(summary, /## Waiting on a known bug that looks fixed[^\n]*\n\n- TC-202 Sales total/);
  assert.match(summary, /## Blocked cases that may lift\n\n- 3 \(TC-201, TC-202, TC-203\)/);
});

test("the gate: a case Blocked on a bug on this branch names the known-bugs row that watches it; known-bugs.md keeps its two tables", (t) => {
  for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
  const map = fs.readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8").replace(/\r\n/g, "\n").replace("| default | default-ui | UI |", "| shop | shop-web | UI |").replace("| default | default-api | API |", "| shop | shop-api | API |");
  const active = "| TC-101 | UI | SHOP-7 | Export the report | 2026-11-20 |";
  const known = TEMPLATE.replace("|---|---|---|---|---|\n", `|---|---|---|---|---|\n${active}\n`);
  const dir = home(t, { "specs/project-map.md": map, [PLAN]: planOf(LINES[3]), "specs/known-bugs.md": known });
  const git = (...args) => spawnSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "home");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !["CI", "GITHUB_ACTIONS"].includes(name)));
  const gate = () => spawnSync(process.execPath, [path.join(KIT, "scripts", "gate", "check.mjs")], { cwd: dir, encoding: "utf8", env: { ...env, AQA_BASE_BRANCH: "" } }).stdout;
  const write = (file, text) => fs.writeFileSync(path.join(dir, file), text);
  const RULE = /Blocked on a bug no test watches \(([^)]*)\)/;

  write(PLAN, planOf(LINES[3], notNow("TC-205", "step 2: a possible bug hides the export · searched: SHOP-9; web/src/export.ts")));
  assert.equal(RULE.exec(gate())?.[1], "205", "a bug no known-bugs row watches");
  write(PLAN, planOf(LINES[3], LINES[1]));
  assert.doesNotMatch(gate(), RULE, "it names TC-101, the row's case id");

  write("specs/known-bugs.md", `${known.trimEnd()}\n\n## Other bugs\n\n- the export is slow\n`);
  assert.match(gate(), /"## Other bugs" — a bug no test watches is not kept here/);
});
