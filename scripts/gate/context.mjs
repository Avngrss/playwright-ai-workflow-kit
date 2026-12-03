import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** What every rule module shares: the test home, its git state, the test list's specs and the report the rules write to. */

export const ROOT = process.cwd();
export const at = (...parts) => path.join(ROOT, ...parts);
export const read = (file) => fs.readFileSync(file, "utf8");
export const rel = (file) => path.relative(ROOT, file).split(path.sep).join("/");

/** The files of specs/ itself — every other Markdown file there is a feature plan. */
export const SPECS_OWN_FILES = new Set(["project-map.md", "known-bugs.md"]);

// Generated, dependency and session folders are never the suite's own code (a Python home's venv and caches among them).
const NOT_SOURCE = new Set(["node_modules", ".git", "state", "reports", "test-results", "playwright-report", ".venv", "__pycache__", ".pytest_cache"]);

/** Files under `dir` (recursively) that pass `keep`. */
export function listFiles(dir, keep = () => true) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return NOT_SOURCE.has(entry.name) ? [] : listFiles(full, keep);
    return keep(full) ? [full] : [];
  });
}

/** The map's §Apps and services rows: { platform, kind } each. */
function appRows() {
  const map = at("specs", "project-map.md");
  if (!fs.existsSync(map)) return [];
  const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(read(map).replace(/\r\n/g, "\n"))?.[1] ?? "";
  return section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split("|").map((cell) => cell.trim()))
    .filter(([, slug]) => slug && slug !== "Platform" && !/^-+$/.test(slug))
    .map(([, platform, , kind]) => ({ platform, kind: kind ?? "" }));
}

/** The apps the map lists (§Apps and services, `Platform` column) — empty while it holds only the template's `default` rows. */
export function registeredPlatforms() {
  const unique = [...new Set(appRows().map(({ platform }) => platform))];
  return unique.length === 1 && unique[0] === "default" ? [] : unique;
}

/** The apps with an API row in the map (its `Kind` names API) — the apps an API scenario can be planned for. */
export function apiPlatforms() {
  return new Set(appRows().filter(({ kind }) => /\bAPI\b/i.test(kind)).map(({ platform }) => platform));
}

const git = (args) => execSync(`git ${args}`, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/**
 * Where this branch left the default branch: the merge base with AQA_BASE_BRANCH, origin's HEAD, main or
 * master — the first that exists. None (no such branch, a clone that fetched only this branch, no commit
 * yet) → null. On the default branch itself it is HEAD: nothing there is being written.
 */
let base;
function branchBase() {
  if (base !== undefined) return base;
  base = null;
  const candidates = [process.env.AQA_BASE_BRANCH, "origin/HEAD", "main", "master", "origin/main", "origin/master"].filter(Boolean);
  for (const ref of candidates) {
    try {
      base = git(`merge-base ${ref} HEAD`).trim() || null;
      return base;
    } catch {
      // that branch does not exist here — the next one
    }
  }
  return base;
}

/**
 * A file's text where this branch left the default branch (`branchBase`; no such branch known → the last
 * commit): undefined when the file did not exist there, null without git or without any commit (a project
 * with no commit yet — then all of it is new).
 */
export function atBase(file) {
  try {
    const from = branchBase() ?? git("rev-parse --verify -q HEAD").trim();
    if (!from) return null;
    // NUL-ended, never quoted: a name with letters outside ASCII comes as it is.
    const fromRoot = git(`ls-files -z --full-name -- "${file}"`).split("\0")[0] || `${git("-c core.quotePath=false rev-parse --show-prefix").trim()}${rel(file)}`;
    const shown = (name) => {
      try {
        return git(`show "${from}:${name}"`);
      } catch {
        return undefined;
      }
    };
    // Renamed since then (committed, or staged with git mv): its text under the old name.
    return shown(fromRoot) ?? (renamedFrom(from).has(fromRoot) ? shown(renamedFrom(from).get(fromRoot)) : undefined);
  } catch {
    return null;
  }
}

let renames;
/** New name → old name of every file renamed since `from` (paths from the repository's root), read once. */
function renamedFrom(from) {
  if (!renames) {
    renames = new Map();
    // NUL-separated: "R<score>", the old path, the new path; any other status, one path.
    const records = git(`diff -M --name-status -z ${from} -- .`).split("\0");
    for (let at = 0; at < records.length; at += 1) {
      if (!records[at]) continue;
      if (/^[RC]/.test(records[at])) {
        if (records[at].startsWith("R")) renames.set(records[at + 2], records[at + 1]);
        at += 2;
      } else at += 1;
    }
  }
  return renames;
}

/**
 * Files under `dir` being written now: changed on this branch since it left the default branch —
 * committed or not, so a commit never turns a failure into a warning and CI (where everything is
 * committed) judges the branch's work as strictly as the working copy — plus the working tree's new and
 * changed ones. With no base to compare with, the working tree's only. null without git.
 */
export function inProgress(dir = "tests") {
  try {
    // git names files from the repository's root; the test home may be a folder inside it.
    const prefix = git("rev-parse --show-prefix").trim();
    const inHome = (file) => path.join(ROOT, file.slice(prefix.length));
    // NUL-separated: a path with spaces comes unquoted, a rename as its new path (its old one follows).
    const files = new Set();
    const records = git(`status --porcelain -z --untracked-files=all -- ${dir}`).split("\0");
    for (let at = 0; at < records.length; at += 1) {
      if (!records[at]) continue;
      files.add(inHome(records[at].slice(3)));
      if (/[RC]/.test(records[at].slice(0, 2))) at += 1;
    }
    const base = branchBase();
    if (base) for (const file of git(`diff --name-only -z ${base} HEAD -- ${dir}`).split("\0").filter(Boolean)) files.add(inHome(file));
    return files;
  } catch {
    return null;
  }
}

/**
 * Files under `dir` changed in the working tree now, not yet committed: `added` — new files (untracked or
 * staged as new), `changed` — every changed one, new ones included. For a rule that judges only what is being
 * typed now: code committed on a branch keeps what it had until someone edits it. null without git.
 */
export function uncommitted(dir = "tests") {
  try {
    const prefix = git("rev-parse --show-prefix").trim();
    const inHome = (file) => path.join(ROOT, file.slice(prefix.length));
    const added = new Set();
    const changed = new Set();
    const records = git(`status --porcelain -z --untracked-files=all -- ${dir}`).split("\0");
    for (let at = 0; at < records.length; at += 1) {
      if (!records[at]) continue;
      const file = inHome(records[at].slice(3));
      changed.add(file);
      if (/^(\?\?|A)/.test(records[at])) added.add(file);
      if (/[RC]/.test(records[at].slice(0, 2))) at += 1;
    }
    return { added, changed };
  } catch {
    return null;
  }
}

/** Failures fail the gate; warnings are smells a reviewer weighs. Every line says how to fix it. */
export function createReport() {
  const failures = [];
  const warnings = [];
  const line = (file, message) => (file ? `${rel(file)} — ${message}` : message);
  return {
    failures,
    warnings,
    fail: (file, message) => failures.push(line(file, message)),
    warn: (file, message) => warnings.push(line(file, message)),
  };
}

/** Two paths of the test home in the order a folder walk meets them: folder by folder, each level by its name. */
function walkOrder(a, b) {
  const [left, right] = [a.split("/"), b.split("/")];
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return left.length - right.length;
}

/**
 * The specs of the test list (ctx.testList — scripts/pack/contracts.md §Test list) in the given layers, layer by layer
 * in that order: each list entry with `path` (the file in this test home, for the report) and `parts` (its place
 * under tests/: [layer, app, area, feature, file] — fewer for a file placed shallower).
 */
export function specsIn(testList, ...layers) {
  return layers.flatMap((layer) =>
    testList.files
      .filter((entry) => entry.layer === layer)
      .sort((a, b) => walkOrder(a.file, b.file))
      .map((entry) => ({ ...entry, path: at(...entry.file.split("/")), parts: entry.file.split("/").slice(1) })),
  );
}

/** The case ids a listed test links (its `cases[]` keys), each once, in the order written. */
export const caseIdsOf = (test) => [...new Set(test.cases.map(({ key }) => key).filter(Boolean))];
