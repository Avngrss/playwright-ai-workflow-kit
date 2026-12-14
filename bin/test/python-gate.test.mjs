/**
 * The Python pack's gate rules (packs/python/scripts/pack/python/gate/) and the R7 drift guard for them — `npm run
 * kit:test`. The shared cases of bin/test/fixtures/drift/gate-*.json give each rule a bad and a good small project; a
 * case with TypeScript files runs against both packs, and both must give the same finding at the same level: its
 * message is written once in the TypeScript pack's words, and the Python pack's is that text with Python's names put in
 * (gate-words.json — the only differences allowed). A case with Python files alone is a rule only Python has, or a
 * Python form the TypeScript pack has no twin of. Every rule of both packs has a twin or a case says why not
 * (PARITY in python/gate/index.mjs), and every Python rule has a case.
 * Each run is the kit's own `qa:gate` in a temp folder (the map with the case's apps, the case's files, git when the
 * case commits some first); only the lines the case names are read. Needs Python 3.9+ for the Python side.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACK = path.join(KIT, "packs", "python");
const FIXTURES = path.join(KIT, "bin", "test", "fixtures", "drift");
const LANGUAGES = ["ts", "python"];

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
const NO_PYTHON = pythonCommand(KIT) ? false : "no Python 3.9+ on this machine (set AQA_PYTHON) — the Python pack reads its source with it";

const words = JSON.parse(fs.readFileSync(path.join(FIXTURES, "gate-words.json"), "utf8")).words;
const snake = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
/** A finding in the TypeScript pack's words → the same finding in the Python pack's (gate-words.json, in order). */
export const inPython = (text) =>
  words.reduce((out, each) => {
    if (Array.isArray(each)) return out.split(each[0]).join(each[1]);
    const pattern = new RegExp(each.re, "g");
    return each.snake ? out.replace(pattern, (match) => snake(match)) : out.replace(pattern, each.to);
  }, text);

const cases = fs
  .readdirSync(FIXTURES)
  .filter((name) => /^gate-.+\.json$/.test(name) && name !== "gate-words.json")
  .flatMap((name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8")).cases.map((each) => ({ ...each, source: name })));

// The kit as a Python test home has it: core's scripts with the Python pack's beside them (made once for every run).
const SCRIPTS = {
  ts: path.join(KIT, "scripts"),
  python: (() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-python-gate-scripts-"));
    fs.cpSync(path.join(KIT, "scripts"), path.join(dir, "scripts"), { recursive: true });
    fs.cpSync(path.join(PACK, "scripts"), path.join(dir, "scripts"), { recursive: true });
    return path.join(dir, "scripts");
  })(),
};
const made = [path.dirname(SCRIPTS.python)];
process.on("exit", () => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const MAP = fs.readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8").replace(/\r\n/g, "\n");
const textOf = (value) => (Array.isArray(value) ? `${value.join("\n")}\n` : value);

/** A project for one run: package.json naming the language, the map with the case's apps, the case's files. */
function project(language, files, { apps = ["shop"], committed = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kit-python-gate-${language}-`));
  made.push(dir);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), textOf(text));
  };
  const rows = apps.flatMap((app) => [`| ${app} | ${app}-web | UI | \`UI_BASE_URL\` | — | |`, `| ${app} | ${app}-api | API | \`API_BASE_URL\` | — | |`]).join("\n");
  write("package.json", JSON.stringify({ name: "gate-case", private: true, kit: { language } }));
  write("specs/project-map.md", MAP.replace(/^\| default \| default-ui \|.*\n\| default \| default-api \|.*$/m, rows));
  if (committed.length) {
    const git = (...args) => execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd: dir, stdio: "pipe" });
    git("init", "-q", "-b", "main");
    for (const file of committed) write(file, files[file]);
    git("add", "-f", ...committed);
    git("commit", "-q", "-m", "base");
  }
  for (const [file, text] of Object.entries(files)) if (!committed.includes(file)) write(file, text);
  return dir;
}

/** The gate's output in a project. */
function gate(dir, language) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS[language], "gate", "check.mjs")], { cwd: dir, env: { ...process.env, AQA_BASE_BRANCH: "" } });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("close", () => resolve(out.replace(/\r\n/g, "\n")));
  });
}

/** Every run of every case, a few at a time: { "<case>|<language>|bad|good": output }. */
async function runAll() {
  const jobs = [];
  for (const each of cases) {
    for (const language of LANGUAGES.filter((name) => each.bad[name] && (name === "ts" || !NO_PYTHON))) {
      for (const side of ["bad", "good"]) {
        if (!each[side]?.[language]) continue;
        const files = { ...(each.files ?? {}), ...each[side][language] };
        jobs.push({ key: `${each.name}|${language}|${side}`, language, files, options: { apps: each.apps, committed: each.committed?.[language] ?? [] } });
      }
    }
  }
  const results = {};
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      results[job.key] = await gate(project(job.language, job.files, job.options), job.language);
    }
  };
  await Promise.all(Array.from({ length: Math.max(2, Math.min(8, os.cpus().length)) }, worker));
  return results;
}

const results = await runAll();

/** The lines a case expects in a language: `✗ <file> — <message>` (a failure) or `! …` (a warning). */
function expectedLines(each, language) {
  return (each.expect ?? [each]).map((one) => {
    const vars = one.vars ?? {};
    const filled = (text, side) => text.replace(/\{(\w+)\}/g, (whole, name) => (vars[name] ? String(vars[name][side] ?? vars[name]) : whole));
    const message = each.bad.ts ? (language === "ts" ? filled(one.message, "ts") : filled(inPython(one.message), "python")) : filled(one.message, "python");
    const file = typeof one.file === "string" ? one.file : one.file[language];
    return `${one.level === "warn" ? "!" : "✗"} ${file} — ${message}`;
  });
}

for (const each of cases) {
  for (const language of LANGUAGES.filter((name) => each.bad[name])) {
    const skip = language === "python" && NO_PYTHON;
    test(`${each.rule} (${language}): ${each.name}`, { skip }, () => {
      const bad = results[`${each.name}|${language}|bad`];
      const lines = bad.split("\n");
      for (const line of expectedLines(each, language)) assert.ok(lines.includes(line), `${each.source}: missing\n  ${line}\nin\n${bad}`);
      const good = results[`${each.name}|${language}|good`];
      if (good === undefined) return;
      for (const line of expectedLines(each, language)) {
        const head = line.replace(/\{\w+\}.*$/, "").slice(0, 120);
        assert.ok(!good.split("\n").some((each) => each.startsWith(head)), `${each.source}: the good project still gives\n  ${head}\nin\n${good}`);
      }
    });
  }
}

test("every TypeScript gate rule has its Python twin, and every Python rule a case", async () => {
  const ts = await import(pathToFileURL(path.join(KIT, "scripts", "pack", "ts", "gate", "index.mjs")).href);
  const python = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "gate", "index.mjs")).href);
  const tsNames = ts.gateRules.map(({ name }) => name);
  const pythonNames = python.gateRules.map(({ name }) => name);
  assert.deepEqual([...tsNames].sort(), [...python.PARITY.ported].sort(), "PARITY.ported lists the TypeScript pack's rules");
  assert.deepEqual([...pythonNames].sort(), [...python.PARITY.ported, ...python.PARITY.pythonOnly].sort(), "the Python pack runs every twin and its own rules");
  const covered = new Set(cases.filter((each) => each.bad.python).map(({ rule }) => rule));
  for (const name of pythonNames) assert.ok(covered.has(name), `no gate-*.json case for the Python rule ${name}`);
  const twins = new Set(cases.filter((each) => each.bad.ts && each.bad.python).map(({ rule }) => rule));
  for (const name of python.PARITY.ported.filter((rule) => !python.PARITY.pythonFormOnly?.[rule])) assert.ok(twins.has(name), `no drift case runs ${name} in both packs`);
});

// The good side above only proves the bad side's exact line is gone; this proves the generated contract gives nothing.
test("a generated contract.py and a client model typed as it types them give no repeat", { skip: NO_PYTHON }, () => {
  const name = cases.find((each) => each.rule === "checkCopiedLines" && each.good?.python?.["src/api/clients/shop/contract.py"])?.name;
  assert.ok(name, "the gate-code.json case with a generated contract.py");
  const good = results[`${name}|python|good`];
  const repeats = good.split("\n").filter((line) => /never copied/.test(line));
  assert.deepEqual(repeats, [], `the generated contract still gives a repeat:\n${good}`);
});
