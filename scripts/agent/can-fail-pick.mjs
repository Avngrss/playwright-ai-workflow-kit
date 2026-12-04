/**
 * can-fail:pick — which changed tests need a `--can-fail` in `npm run verify`, and a ready spoiled line for each,
 * read from the git diff (the verify skill §2 Can fail):
 *
 *   npm run can-fail:pick -- [<spec…>] [--base <ref>]
 *
 * The specs: those named, else every spec under tests/ changed against the default branch (its merge base with HEAD:
 * commits, the working tree and new files alike); `--base <ref>` diffs against that ref instead (HEAD~1: the last
 * commit and the working tree). Whitespace alone is no change.
 *
 * Which test and which check a changed line is in comes from the active pack's test list (`tests[]` spans and their
 * `checks[]`, scripts/pack/contracts.md §Test list) of the text now and at the base; per changed test:
 *   needs --can-fail — a check now expects something no removed check of the test expected (`pack.expectationOf`: its
 *                      subject — a locator — aside), or a line stating an expected value changed (`pack.statesExpected`);
 *   none             — only locators, steps, comments or other code changed;
 *   a check removed  — none added in its place: nothing to spoil, the review weighs it.
 * For a test that needs it, the first line of its changed checks a swap spoils (`pack.spoilOf`) comes as a ready
 * `--can-fail "<file>:<line>=<spoiled line>"` (quoted for a POSIX shell), else "pick the main check by hand". The
 * agent still confirms the line is the test's MAIN check — the one its case is about. Read-only.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadPack } from "../pack/index.mjs";

const ROOT = process.cwd();
const USAGE = "npm run can-fail:pick -- [<spec…>] [--base <ref>]";
const posix = (file) => file.split(path.sep).join("/");
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
const tryGit = (...args) => {
  try {
    return git(...args).trim();
  } catch {
    return undefined;
  }
};
const stop = (message) => {
  console.log(`can-fail:pick: ${message}\n${USAGE}`);
  process.exit(2);
};

// ── The call ──────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
let base;
const named = [];
for (let at = 0; at < argv.length; at += 1) {
  if (argv[at] === "--base") {
    base = argv[(at += 1)];
    if (!base) stop("--base takes a ref");
  } else if (argv[at].startsWith("--")) stop(`unknown option "${argv[at]}"`);
  else named.push(posix(path.relative(ROOT, path.resolve(ROOT, argv[at].replace(/:\d+$/, "")))));
}

/** The default branch's merge base with HEAD: origin's HEAD, else origin/main, origin/master, main, master. */
function defaultBase() {
  for (const ref of [tryGit("symbolic-ref", "--short", "refs/remotes/origin/HEAD"), "origin/main", "origin/master", "main", "master"].filter(Boolean)) {
    const commit = tryGit("merge-base", "HEAD", ref);
    if (commit) return { ref, commit };
  }
  return undefined;
}

const from = base ? { ref: base, commit: tryGit("rev-parse", "--verify", "--quiet", `${base}^{commit}`) } : defaultBase();
if (!from?.commit) stop(base ? `no such ref "${base}"` : "no default branch found (origin/HEAD, main, master) — give one with --base <ref>");
const pack = await loadPack(ROOT);

// ── The diff: per spec, the changed lines of the new text and of the old one ──────────────────────────
const isSpec = (file) => file.startsWith("tests/") && pack.layout.isSpec(file);
const changes = new Map(); // file → { added: [line…], removed: [line…], new }
let current;
let created = false;
for (const line of git("diff", "--relative", "--no-color", "--no-ext-diff", "--ignore-all-space", "-U0", from.commit, "--", "tests").split(/\r?\n/)) {
  if (line.startsWith("--- ")) created = line === "--- /dev/null";
  if (line.startsWith("+++ ")) {
    const file = line.slice(4).replace(/^b\//, "");
    current = file === "/dev/null" ? undefined : { added: [], removed: [], new: created };
    if (current) changes.set(file, current);
    continue;
  }
  const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
  if (hunk && current) {
    const [oldStart, oldCount, newStart, newCount] = [Number(hunk[1]), Number(hunk[2] ?? 1), Number(hunk[3]), Number(hunk[4] ?? 1)];
    for (let at = 0; at < oldCount; at += 1) current.removed.push(oldStart + at);
    for (let at = 0; at < newCount; at += 1) current.added.push(newStart + at);
  }
}
for (const file of (tryGit("ls-files", "--others", "--exclude-standard", "--", "tests") ?? "").split(/\r?\n/).filter(Boolean)) {
  const lines = fs.readFileSync(path.join(ROOT, file), "utf8").split("\n").length;
  changes.set(posix(file), { added: Array.from({ length: lines }, (_, at) => at + 1), removed: [], new: true });
}
for (const [file] of changes) if (!isSpec(file) || (named.length && !named.includes(file))) changes.delete(file);

console.log(`can-fail:pick — against ${from.ref} (${from.commit.slice(0, 9)}), the working tree included`);
if (!changes.size) {
  console.log(named.length ? `No change in ${named.join(", ")}.` : "No spec changed.");
  process.exit(0);
}

// ── Each version of each spec: its text and its tests as the pack lists them ──────────────────────────
const textNow = (file) => (fs.existsSync(path.join(ROOT, file)) ? fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n") : "");
const textBefore = (file, isNew) => (isNew ? "" : (tryGit("show", `${from.commit}:./${file}`) ?? "").replace(/\r\n/g, "\n"));
const listOf = (texts) => {
  const given = Object.fromEntries(Object.entries(texts).filter(([, text]) => text));
  const list = Object.keys(given).length ? pack.listTests({ sources: given }) : { files: [] };
  return new Map(list.files.map(({ file, tests }) => [file, tests]));
};
const files = [...changes.keys()].sort();
const nowTexts = Object.fromEntries(files.map((file) => [file, textNow(file)]));
const beforeTexts = Object.fromEntries(files.map((file) => [file, textBefore(file, changes.get(file).new)]));
const [listNow, listBefore] = [listOf(nowTexts), listOf(beforeTexts)];

/** A version of a spec: its lines and its tests, each check with its text. */
function versionOf(text, tests = []) {
  const lines = text.split("\n");
  const textOf = ({ line, endLine }) => lines.slice(line - 1, endLine).join("\n");
  return { lines, tests: tests.map((test) => ({ ...test, checks: test.checks.map((check) => ({ ...check, expects: pack.expectationOf(textOf(check)) })) })) };
}
/** The innermost test whose span holds a line. */
const testAt = (version, line) => version.tests.filter((test) => test.line <= line && line <= test.endLine).at(-1);
const checkAt = (test, line) => test?.checks.find((check) => check.line <= line && line <= check.endLine);

/** What a changed line is: blank · check (in a check, or stating an expected value) · code. */
function kindOf(version, line) {
  const text = version.lines[line - 1] ?? "";
  if (!text.trim()) return "blank";
  return checkAt(testAt(version, line), line) || pack.statesExpected(text) ? "check" : "code";
}

/** The changed check lines of one test that change what it expects (a check only moved, or only its subject changed, does not). */
function changedExpectations(now, before, plus, minus) {
  const gone = [...new Set(minus.map(({ line }) => checkAt(testAt(before, line), line)).filter(Boolean))].map(({ expects }) => expects);
  const judged = new Map();
  return plus
    .filter(({ kind }) => kind === "check")
    .filter(({ line }) => {
      const check = checkAt(testAt(now, line), line);
      if (!check) return true; // an expected value outside a check
      if (!judged.has(check)) {
        const at = gone.indexOf(check.expects);
        judged.set(check, at === -1);
        if (at !== -1) gone.splice(at, 1);
      }
      return judged.get(check);
    })
    .map(({ line }) => line);
}

/** A POSIX shell's double-quoted argument. */
const shellQuoted = (text) => `"${text.replace(/(["\\$`])/g, "\\$1")}"`;

// ── Per spec, per test ────────────────────────────────────────────────────────────────────────────────
let proposed = 0;
for (const file of files) {
  const { added, removed, new: isNew } = changes.get(file);
  const now = versionOf(nowTexts[file], listNow.get(file));
  const before = versionOf(beforeTexts[file], listBefore.get(file));
  const byTest = new Map(); // title → { added: [{ line, kind }], removed: [{ line, kind }] }
  const of = (title) => byTest.get(title) ?? byTest.set(title, { added: [], removed: [] }).get(title);
  for (const line of added) of(testAt(now, line)?.title ?? "").added.push({ line, kind: kindOf(now, line) });
  for (const line of removed) of(testAt(before, line)?.title ?? "").removed.push({ line, kind: kindOf(before, line) });
  console.log(`\n${file}${isNew ? " (new)" : ""}`);
  for (const [title, { added: plus, removed: minus }] of byTest) {
    const kinds = new Set([...plus, ...minus].map(({ kind }) => kind).filter((kind) => kind !== "blank"));
    if (!kinds.size) continue;
    if (!title) {
      console.log("  (outside the tests) — none: a changed helper or setup is proven by the tests using it");
      continue;
    }
    const test = now.tests.find((each) => each.title === title);
    if (!test) {
      console.log(`  "${title}" — removed (or renamed): nothing to prove here`);
      continue;
    }
    const checkLines = changedExpectations(now, before, plus, minus);
    if (!checkLines.length) {
      const removedOnly = !plus.some(({ kind }) => kind === "check") && minus.some(({ kind }) => kind === "check");
      console.log(`  "${title}" — ${removedOnly ? "a check removed, none added: nothing to spoil — the review weighs the removal" : "none: only locators, steps or other code changed"}`);
      continue;
    }
    // The changed lines first, then the other lines of their checks (a matcher on the line below its subject).
    const candidates = [...new Set(checkLines.flatMap((line) => {
      const check = checkAt(test, line);
      return [line, ...(check ? Array.from({ length: check.endLine - check.line + 1 }, (_, at) => check.line + at) : [])];
    }))];
    const pick = candidates.map((line) => ({ line, spoiled: pack.spoilOf(now.lines[line - 1]) })).find(({ spoiled }) => spoiled);
    const where = `line${checkLines.length > 1 ? "s" : ""} ${checkLines.slice(0, 6).join(", ")}${checkLines.length > 6 ? ", …" : ""}`;
    if (pick) {
      console.log(`  "${title}" — needs --can-fail (a check changed: ${where})`);
      console.log(`    --can-fail ${shellQuoted(`${file}:${pick.line}=${pick.spoiled}`)}`);
      proposed += 1;
    } else console.log(`  "${title}" — needs --can-fail (a check changed: ${where}) — pick the main check by hand: no mechanical spoil on these lines`);
  }
}
console.log(`\n${proposed ? "Confirm each proposed line is the test's MAIN check (the one its case is about) before passing it to verify; spoil that check instead when it is not — " : ""}one --can-fail per test (the verify skill §2).`);
