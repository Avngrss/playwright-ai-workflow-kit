/**
 * Every plan's Blocked lines in one list — the verify skill §12 "Recheck the blocked cases" (`/blocked`). A Blocked
 * line is re-checked when its plan is next touched (plans.md §A later pass); a plan nobody touches keeps its cases
 * Blocked for good. This lists them all, and first the lines with a sign their reason changed — signs a script can
 * see, never a verdict:
 *   - it waits on another case ("the same as TC-101", "as TC-101") that is Blocked no more: a case block, a test,
 *     or another Not now status;
 *   - it names a known bug (the row's case id or ticket) whose row is closed in specs/known-bugs.md;
 *   - it waits on an account, and the map's `## Auth` changed after the line's date.
 * Apart from the signs: a line Blocked on a bug no row of specs/known-bugs.md watches (`unwatched` — written before the
 * gate's rule, or the row closed while the bug stays): no run tells when that bug is fixed, so it is listed on its own —
 * the agent finds its ticket in the tracker and reads its state (the verify skill §8.3, "After a regression run").
 * What a reason names otherwise (a rule in the docs, data on the stand) the agent reads; lifting a case is the
 * user's call, never done here.
 *
 *   npm run blocked [-- --app <app>] [--json]
 *
 * Exit 0 always: a list.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPlans } from "../gate/plans.mjs";
import { loadPack } from "../pack/index.mjs";
import { caseIdOf, names, waitsOn, watchersOf } from "./blocked-on.mjs";

const WAITS_ON_CASE = /\b(?:the same as|as)\s+([A-Z][A-Z0-9]*-\d+)(?![0-9])/g;
const WAITS_ON_ACCOUNT = /unblocks?:[^·;]*\baccount|\bno (?:test |such |other |second )?account\b|\b(?:second|another|other) (?:test )?account\b/i;
const BUG_NAMED = /\b(stand is wrong|possible bug|a bug|the bug|known bug)\b/i;
const DAY = 86_400_000;
const number = (id) => id.replace(/^[A-Z][A-Z0-9]*-/, "");

const today = () => new Date().toISOString().slice(0, 10);
const daysSince = (date) => (date ? Math.floor((Date.parse(today()) - Date.parse(date)) / DAY) : null);

/** The case numbers the tests link (the pack's test list, scripts/pack/contracts.md §Test list). */
export const testedIdsOf = (list) => new Set((list?.files ?? []).flatMap(({ tests }) => tests.flatMap(({ cases = [] }) => cases.map(({ key }) => key).filter(Boolean))));

/** specs/known-bugs.md's closed rows: [{ test, ticket, closed, how }]. */
function closedBugs(root) {
  const file = path.join(root, "specs", "known-bugs.md");
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((line) => /^## Closed\b/.test(line));
  if (at === -1) return [];
  return lines
    .slice(at)
    .filter((line) => line.startsWith("|") && !/^\|\s*Test\s*\|/.test(line) && !/^\|[\s|:-]+\|$/.test(line))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().replace(/^`|`$/g, "")))
    .map(([test, , ticket, , , closed, how]) => ({ test, ticket, closed, how }));
}

/** The ids that watch a bug now: the case id and the ticket of each row above `## Closed` in specs/known-bugs.md. */
function bugWatchers(root) {
  const file = path.join(root, "specs", "known-bugs.md");
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const closed = text.search(/^## Closed\b/m);
  return (closed === -1 ? text : text.slice(0, closed))
    .split("\n")
    .filter((line) => line.startsWith("|") && !/^\|\s*Test\s*\|/.test(line) && !/^\|[\s|:-]+\|$/.test(line))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().replace(/^`|`$/g, "")))
    .flatMap(([test, , ticket]) => watchersOf({ test, ticket }));
}

/** The map's `## Auth` section as it is now, and as it was on a date (null: no commit of the map before it). */
function authSection(text) {
  return /^## Auth\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec((text ?? "").replace(/\r\n/g, "\n"))?.[1].trim() ?? null;
}
function authOn(root, date) {
  try {
    const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 });
    const commit = git(["rev-list", "-1", `--before=${date}T23:59:59`, "HEAD", "--", "specs/project-map.md"]).trim();
    return commit ? authSection(git(["show", `${commit}:specs/project-map.md`])) : null;
  } catch {
    return null;
  }
}

/** Each Blocked line with its signs: { plan, ids, title, since, days, reason, signs: [text], unwatched }. `tested`: testedIdsOf. */
export function blockedLines(root, { app, tested = new Set() } = {}) {
  const plans = readPlans(root, app);
  const allPlans = app ? readPlans(root) : plans;
  const ready = new Set(allPlans.flatMap(({ cases }) => cases.flatMap(({ ids }) => ids ?? [])));
  const notNowOf = new Map();
  for (const { notNow } of allPlans) for (const line of notNow) for (const id of line.ids ?? []) notNowOf.set(id, line.status);
  const bugs = closedBugs(root);
  const watchers = bugWatchers(root);
  const mapFile = path.join(root, "specs", "project-map.md");
  const authNow = fs.existsSync(mapFile) ? authSection(fs.readFileSync(mapFile, "utf8")) : null;
  const authThen = new Map();

  return plans.flatMap(({ plan, notNow }) =>
    notNow
      .filter(({ status }) => status === "blocked")
      .map(({ ids = [], title, since, line, reason }) => {
        const signs = [];
        const own = new Set(ids);
        for (const id of new Set([...(reason ?? "").matchAll(WAITS_ON_CASE)].map((match) => match[1]))) {
          const key = number(id);
          if (own.has(key)) continue;
          if (tested.has(key)) signs.push(`${id}, which it waits on, has a test now`);
          else if (ready.has(key)) signs.push(`${id}, which it waits on, is a case block now (ready to write)`);
          else if (notNowOf.has(key) && notNowOf.get(key) !== "blocked") signs.push(`${id}, which it waits on, is "${notNowOf.get(key)}" now`);
        }
        for (const bug of bugs) {
          const named = watchersOf(bug).find((id) => !(id === caseIdOf(bug.test) && own.has(number(id))) && names(line, id));
          if (named) signs.push(`its known bug (${named}) was closed ${bug.closed}: ${bug.how}`);
        }
        if (since && authNow !== null && WAITS_ON_ACCOUNT.test(reason ?? "")) {
          if (!authThen.has(since)) authThen.set(since, authOn(root, since));
          const then = authThen.get(since);
          if (then !== null && then !== authNow) signs.push(`it waits on an account, and the map's "## Auth" changed after ${since}`);
        }
        const unwatched = BUG_NAMED.test(reason ?? "") && !signs.length && !waitsOn({ title, line }, watchers);
        return { plan, ids, title, since, days: daysSince(since), reason: reason ?? "", signs, unwatched };
      }),
  );
}

const cut = (text, size) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);

/** The printed list: the lines with a sign first, then the rest by plan, oldest first, one reason shared by several lines once. */
export function shownLines(lines) {
  if (!lines.length) return ["Blocked: none."];
  const oldest = lines.reduce((first, line) => (line.since && (!first || line.since < first) ? line.since : first), null);
  const out = [`Blocked: ${lines.length} line(s) in ${new Set(lines.map(({ plan }) => plan)).size} plan(s)${oldest ? `, the oldest since ${oldest} (${daysSince(oldest)} days)` : ""}.`];
  const signed = lines.filter(({ signs }) => signs.length);
  out.push("", `A sign the reason changed (${signed.length})${signed.length ? " — read these first:" : "."}`);
  for (const line of signed) {
    out.push(`  ${line.title} — ${line.plan} · since ${line.since ?? "?"}`);
    for (const sign of line.signs) out.push(`    · ${sign}`);
  }
  const unwatched = lines.filter(({ signs, unwatched: lost }) => !signs.length && lost);
  if (unwatched.length) {
    out.push("", `Blocked on a bug no test watches (${unwatched.length}) — no run tells when it is fixed: find its ticket in the tracker and read its state:`);
    for (const line of unwatched) out.push(`  ${cut(line.title, 110)} — ${line.plan} · since ${line.since ?? "?"} (${line.days ?? "?"} d) — ${cut(line.reason, 150)}`);
  }
  const rest = lines.filter(({ signs, unwatched: lost }) => !signs.length && !lost);
  out.push("", `No sign the script can see (${rest.length}) — the agent reads each reason against what it names:`);
  const byPlan = new Map();
  for (const line of rest) byPlan.set(line.plan, [...(byPlan.get(line.plan) ?? []), line]);
  for (const [plan, own] of byPlan) {
    out.push(`  ${plan} (${own.length}):`);
    const byReason = new Map();
    for (const line of own.sort((a, b) => (a.since ?? "").localeCompare(b.since ?? ""))) byReason.set(line.reason, [...(byReason.get(line.reason) ?? []), line]);
    for (const [reason, same] of byReason) {
      const head = same.length === 1 ? same[0].title : `${same.length} lines, one reason: ${same.map(({ title }) => caseIdOf(title) ?? title).join(", ")}`;
      out.push(`    ${cut(head, 110)} · since ${same[0].since ?? "?"} (${same[0].days ?? "?"} d) — ${cut(reason, 150)}`);
    }
  }
  out.push("", "Lifting a case is the user's call: the agent shows what it found, and only a lifted case goes back into its plan.");
  return out;
}

async function main(argv, root = process.cwd()) {
  const app = argv.includes("--app") ? argv[argv.indexOf("--app") + 1] : undefined;
  // The tests' case links come from the pack's static list; without a pack the signs leave "has a test now" out.
  const tested = await loadPack(root)
    .then((pack) => testedIdsOf(pack.listTests()))
    .catch(() => new Set());
  const lines = blockedLines(root, { app, tested });
  if (argv.includes("--json")) console.log(JSON.stringify(lines, null, 2));
  else console.log(shownLines(lines).join("\n"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
