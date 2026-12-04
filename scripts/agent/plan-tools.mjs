/**
 * A plan's chores the agent would otherwise do by hand (agents/rules/plans.md §Plan body). Each reads or writes one
 * plan, keeps its line endings and changes no line but the ones it names.
 *
 *   npm run plan:not-now -- <plan> <block #> --status <Blocked|Postponed|Cannot be automated|Gap|Needs <owner>|Covered by <#N | spec path>> --reason "<text>" [--searched "<place>; <place>"]
 *     Moves block <#> out of `## Test cases` into a `## Not now` line in the plan's shape —
 *     `- <Title> · TMS: <ids | —> · <Status> since <today> — <reason>[ · searched: <places>]` — renumbers the blocks
 *     after it (### n.) and every `#N` in the plan (its header, briefs, the Browsers lines, the new line itself — never
 *     the change log, which is history), and the `#N` after this plan's name (its path, folder or feature title) on
 *     the lines of specs/project-map.md. Blocked needs --searched (`none (<why>)` where no search lifts it). A
 *     reference to the moved block itself is left as it is and printed for the agent to reword.
 *
 *   npm run plan:log -- <plan> "<what changed>" [--cases <ids>] [--correction "<case id> step <n> — <before> → <after>"]
 *     Appends `- <today> — <what changed> — cases affected: <ids | none>` to `## Change log`; with --correction also
 *     `- <the correction>` to `## Manual case corrections` (made before `## Change log` when missing) — only for a
 *     correction the user chose (plans.md §TMS cases, "Case drift").
 *
 * Exit 0: written · 1: nothing written, the last line says why.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { casesOf } from "../gate/plans.mjs";
import { planPlace, posix, stopper } from "./plan-block.mjs";

const ROOT = process.cwd();
const USAGE = {
  "not-now":
    'npm run plan:not-now -- <plan> <block #> --status <Blocked|Postponed|Cannot be automated|Gap|Needs <owner>|Covered by <#N | spec path>> --reason "<text>" [--searched "<place>; <place>"]',
  log: 'npm run plan:log -- <plan> "<what changed>" [--cases <ids>] [--correction "<case id> step <n> — <before> → <after>"]',
};

/** Today as the plans write dates — the local calendar day. */
const today = () => new Date().toLocaleDateString("sv-SE");
const unique = (items) => [...new Set(items.filter(Boolean))];
const escape = (words) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The plan file: { place, full, eol, text } (text with "\n" line ends), or a stop. */
function openPlan(given, stop) {
  if (!given || given.startsWith("--")) stop("name the plan first");
  const place = planPlace(given);
  const full = path.resolve(ROOT, given);
  if (!fs.existsSync(full)) stop(`no plan at ${posix(given)}`);
  if (!place) stop(`${posix(given)} is not a plan — specs/<app>/<area>/<feature>/<feature>.md, or a journey's specs/e2e/<app>/<area>/<journey>.md`);
  const original = fs.readFileSync(full, "utf8");
  return { place, full, eol: original.includes("\r\n") ? "\r\n" : "\n", text: original.replace(/\r\n/g, "\n") };
}

/** A `## <name>` section: { head, start (after its heading line), end (the next "## " or the end), body }, or undefined. */
function sectionOf(text, name) {
  const head = new RegExp(`^## ${escape(name)}[ \\t]*$`, "m").exec(text);
  if (!head) return undefined;
  const start = head.index + head[0].length;
  const next = /^## /m.exec(text.slice(start));
  const end = next ? start + next.index : text.length;
  return { head: head.index, start, end, body: text.slice(start, end) };
}

/** `line` appended at the end of section `name`, the blank lines it had before the next section kept. */
function appendToSection(text, name, line) {
  const section = sectionOf(text, name);
  const kept = section.body.replace(/\s+$/, "");
  const trailing = section.body.slice(kept.length);
  const after = section.end < text.length ? (trailing.includes("\n") ? trailing.slice(trailing.indexOf("\n")) : "\n") : "\n";
  return `${text.slice(0, section.start)}${kept}\n${line}${after}${text.slice(section.end)}`;
}

/** The options after the positional ones: { values, positional }; each flag of `flags` takes one value. */
function options(argv, flags, stop, usage) {
  const values = {};
  const positional = [];
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    if (!flags.includes(arg)) stop(`unknown option "${arg}"\n${usage}`);
    const value = argv[at + 1];
    if (value === undefined || value.startsWith("--")) stop(`${arg} takes a value\n${usage}`);
    values[arg.slice(2)] = value.replace(/\s+/g, " ").trim();
    at += 1;
  }
  return { values, positional };
}

// ---------------------------------------------------------------- plan:not-now

// The statuses a Not now line takes (gate/plans.mjs reads the line with the same words).
const STATUS = /^(Blocked|Postponed|Cannot be automated|Gap|Covered by [^·—]+|Needs (?:API|UI|E2E)(?:\s*\+\s*(?:API|UI|E2E))*)$/;

/** Every "#N" in `text` with N above `moved` one lower; "#moved" itself kept → { text, changed }. */
export function renumber(text, moved) {
  let changed = 0;
  const out = text.replace(/(?<![\w#&])#(\d+)(?!\d)/g, (whole, n) => {
    const number = Number(n);
    if (number <= moved) return whole;
    changed += 1;
    return `#${number - 1}`;
  });
  return { text: out, changed };
}

/** The `#N` runs right after one of `names` ("orders #3", "orders.md #3–#5", "orders: #3, #4 and #7") renumbered. */
function renumberAfterNames(text, names, moved) {
  let changed = 0;
  const kept = [];
  const refs = String.raw`#\d+(?:\s*(?:[–-]|,|and|&)\s*#\d+)*`;
  const pattern = new RegExp(`(${names.map(escape).join("|")})(\\W{0,3}\\s*)(${refs})`, "gi");
  const out = text.replace(pattern, (whole, name, gap, run) => {
    const result = renumber(run, moved);
    changed += result.changed;
    if (new RegExp(`#${moved}(?!\\d)`).test(run)) kept.push(whole);
    return `${name}${gap}${result.text}`;
  });
  return { text: out, changed, kept };
}

function notNow(argv) {
  const stop = stopper("plan:not-now");
  const { values, positional } = options(argv, ["--status", "--reason", "--searched"], stop, USAGE["not-now"]);
  const plan = openPlan(positional[0], stop);
  const moved = Number(positional[1]);
  if (!Number.isInteger(moved) || moved < 1) stop(`name the block's number after the plan\n${USAGE["not-now"]}`);
  if (!values.status || !STATUS.test(values.status)) stop(`--status is Blocked, Postponed, Cannot be automated, Gap, Needs <API|UI|E2E> or Covered by <#N | spec path>${values.status ? `, not "${values.status}"` : ""}`);
  if (!values.reason) stop("--reason is one clause a QA engineer can act on (Blocked: the step that stops it and what unblocks it)");
  if (values.status === "Blocked" && !values.searched) stop('Blocked needs --searched "<place> (<result>); <place>" — or "none (<why>)" where no search lifts it (agents/rules/plans.md §Searched before blocked)');
  if (/\s·\s+searched:/.test(values.reason)) stop("--reason without its searched tail — the places go in --searched");

  const cases = sectionOf(plan.text, "Test cases");
  if (!cases) stop(`${plan.place.file} has no "## Test cases" section`);
  const parts = cases.body.split(/^(?=### \d+\.)/m);
  const at = parts.findIndex((part) => new RegExp(`^### ${moved}\\.`).test(part));
  if (at < 0) stop(`no block #${moved} in ${plan.place.file} §Test cases`);
  const block = parts[at];
  const title = /^### \d+\.\s*(.*)$/m.exec(block)[1].trim();
  const tmsField = /^- Level:.*?\bTMS:\s*(.+)$/m.exec(block)?.[1]?.trim() ?? "";
  const written = casesOf(block)[0]?.written ?? [];
  const tms = written.length ? written.join(", ") : /^\d+(?:\s*,\s*\d+)*$/.test(tmsField) ? tmsField : "—";
  const searched = values.searched ? ` · searched: ${values.searched}` : "";
  const line = `- ${title} · TMS: ${tms} · ${values.status} since ${today()} — ${values.reason}${searched}`;

  // The block out; the ones after it one number lower. A removed last block's blank lines stay with the section.
  const later = parts.slice(at + 1).map((part) => part.replace(/^### (\d+)\./, (whole, n) => `### ${Number(n) - 1}.`));
  let body = [...parts.slice(0, at), ...later].join("");
  if (!later.length) body = `${body.replace(/\s+$/, "")}${block.slice(block.replace(/\s+$/, "").length) || "\n"}`;
  let text = `${plan.text.slice(0, cases.start)}${body}${plan.text.slice(cases.end)}`;
  if (!sectionOf(text, "Not now")) {
    const after = sectionOf(text, "Test cases");
    text = `${text.slice(0, after.end).replace(/\s*$/, "\n\n")}## Not now\n${after.end < text.length ? "\n" : ""}${text.slice(after.end)}`;
  }
  text = appendToSection(text, "Not now", line);

  const blocksMoved = later.map((part) => /^### (\d+)\./.exec(part)?.[1]).filter(Boolean);
  // The change log is history: its lines keep the numbers they were written with.
  const changeLog = sectionOf(text, "Change log");
  const refs = changeLog
    ? (() => {
        const before = renumber(text.slice(0, changeLog.start), moved);
        const after = renumber(text.slice(changeLog.end), moved);
        return { text: before.text + changeLog.body + after.text, changed: before.changed + after.changed };
      })()
    : renumber(text, moved);
  // The new line's own references were in the numbering before the move: renumbered with the rest.
  const added = renumber(line, moved).text;
  const stale = refs.text.split("\n").filter((each) => each !== added && new RegExp(`(?<![\\w#&])#${moved}(?!\\d)`).test(each) && !(changeLog && changeLog.body.includes(each)));
  fs.writeFileSync(plan.full, refs.text.replace(/\n/g, plan.eol));

  const report = [`plan:not-now — #${moved} moved from ${plan.place.file} §Test cases to §Not now:`, "", added, ""];
  report.push(blocksMoved.length ? `Renumbered: ${blocksMoved.map((n) => `#${Number(n) + 1} → #${n}`).join(", ")}; ${refs.changed} #N reference(s) in the plan updated.` : "No block after it — nothing renumbered.");

  // The map's lines naming this plan: its path, its file, its folder slug, its feature title.
  const mapFile = path.join(ROOT, "specs", "project-map.md");
  if (fs.existsSync(mapFile) && blocksMoved.length) {
    const original = fs.readFileSync(mapFile, "utf8");
    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    const heading = /^# (.+)$/m.exec(plan.text)?.[1] ?? "";
    const feature = heading.split(/\s+[—–]\s+/).at(-1)?.trim();
    const names = unique([plan.place.file, `${plan.place.name}.md`, plan.place.name, feature].filter((name) => name && name.length > 2)).sort((a, b) => b.length - a.length);
    const result = renumberAfterNames(original.replace(/\r\n/g, "\n"), names, moved);
    if (result.changed) {
      fs.writeFileSync(mapFile, result.text.replace(/\n/g, eol));
      report.push(`specs/project-map.md: ${result.changed} #N reference(s) after "${names.join('" / "')}" updated.`);
    } else report.push("specs/project-map.md: no #N reference to this plan's blocks.");
    for (const kept of result.kept) report.push(`! specs/project-map.md still names the moved block: "${kept}" — reword it`);
  }
  for (const each of stale) report.push(`! the plan still names #${moved} (the moved block): ${each.trim().slice(0, 160)} — reword it`);
  report.push("", `Then: npm run plan:log -- ${plan.place.file} "#${moved} to Not now: ${values.status.toLowerCase()}" --cases ${tms === "—" ? "none" : tms.replace(/\s+/g, "")}`);
  console.log(report.join("\n"));
}

// ---------------------------------------------------------------- plan:log

function log(argv) {
  const stop = stopper("plan:log");
  const { values, positional } = options(argv, ["--cases", "--correction"], stop, USAGE.log);
  const plan = openPlan(positional[0], stop);
  const what = positional.slice(1).join(" ").replace(/\s+/g, " ").trim();
  if (!what) stop(`say what changed, in one line\n${USAGE.log}`);
  if (values.correction && !/→/.test(values.correction)) stop('--correction is "<case id> step <n> — <before> → <after>" (expected "<the case>" → "<what the stand does>", or data "<the case\'s value>" → "<the criterion>")');
  const entry = `- ${today()} — ${what} — cases affected: ${values.cases ?? "none"}`;
  let text = plan.text;
  if (!sectionOf(text, "Change log")) {
    const brief = /^## (?:API|UI|E2E) brief[ \t]*$/m.exec(text);
    text = brief ? `${text.slice(0, brief.index)}## Change log\n\n${text.slice(brief.index)}` : `${text.replace(/\s*$/, "\n\n")}## Change log\n`;
  }
  const printed = [];
  if (values.correction) {
    const correction = `- ${values.correction.replace(/^- /, "")}`;
    if (!sectionOf(text, "Manual case corrections")) {
      const changes = sectionOf(text, "Change log");
      text = `${text.slice(0, changes.head)}## Manual case corrections\n\n${text.slice(changes.head)}`;
      printed.push("## Manual case corrections made before ## Change log");
    }
    text = appendToSection(text, "Manual case corrections", correction);
    printed.push(`§Manual case corrections: ${correction}`);
  }
  text = appendToSection(text, "Change log", entry);
  fs.writeFileSync(plan.full, text.replace(/\n/g, plan.eol));
  console.log([`plan:log — ${plan.place.file}:`, ...printed, `§Change log: ${entry}`].join("\n"));
}

const COMMANDS = { "not-now": notNow, log };

function main([command, ...argv]) {
  const run = COMMANDS[command];
  if (!run) {
    console.log(`plan-tools: nothing done — the subcommand is one of ${Object.keys(COMMANDS).join(", ")}\n${Object.values(USAGE).join("\n")}`);
    process.exit(1);
  }
  run(argv);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
