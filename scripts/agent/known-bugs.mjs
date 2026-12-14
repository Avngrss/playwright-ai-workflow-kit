/**
 * known-bugs — keeps specs/known-bugs.md, the tests that fail on something known and waiting on people (a bug filed,
 * a bug not filed yet, a question asked), so a row always names a real test and one of its real steps.
 *
 *   npm run known-bugs -- add <test title or case id> --ticket <id | "not filed" | "question: <what, of whom>"> --step "<step title>" [--layer api|ui|e2e]
 *   npm run known-bugs -- close <test title or case id> --how "<fixed | fixed before it was filed | answered as intended | the product changed>" [--layer …]
 *   npm run known-bugs -- list
 *
 * add     finds the test in the pack's test list (scripts/pack/contracts.md) — its title equal, or starting with
 *         "<case id> · " — takes the layer from its folder unless --layer names it, and checks that --step is one of
 *         that test's step titles (else refuses, listing them). Adds the row above `## Closed` with Since = today.
 *         A row for the same test and layer is refused.
 * close   moves the row to the `## Closed` table with Closed = today and How (the section is added when missing), then
 *         names the plans' Blocked cases waiting on it — their *Not now* line names the row's case id or ticket
 *         (blocked-on.mjs): the user's to plan again.
 * list    the rows above `## Closed`: what each waits for and for how many days.
 *
 * The test home is the folder the command runs in; it writes only specs/known-bugs.md, keeping its line endings.
 * Exit 0: done · 1: refused, nothing written (the last line says why).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPack } from "../pack/index.mjs";
import { blockedOn, shownBlocked } from "./blocked-on.mjs";

export const HOWS = ["fixed", "fixed before it was filed", "answered as intended", "the product changed"];
const LAYERS = ["api", "ui", "e2e"];
const ACTIVE_HEADER = ["| Test | Layer | Ticket | Fails at step | Since |", "|---|---|---|---|---|"];
const CLOSED_HEADER = ["| Test | Layer | Ticket | Fails at step | Since | Closed | How |", "|---|---|---|---|---|---|---|"];
const USAGE = [
  'npm run known-bugs -- add <test title or case id> --ticket <id | "not filed" | "question: <what, of whom>"> --step "<step title>" [--layer api|ui|e2e]',
  `npm run known-bugs -- close <test title or case id> --how "<${HOWS.join(" | ")}>" [--layer api|ui|e2e]`,
  "npm run known-bugs -- list",
];

/** A refusal: nothing written, the message says why. */
export class Refused extends Error {
  constructor(message, extra = []) {
    super(message);
    this.extra = extra;
  }
}
const refuse = (message, extra) => {
  throw new Refused(message, extra);
};

/** Today as the plans write dates — the local calendar day. */
const today = () => new Date().toLocaleDateString("sv-SE");

const cellsOf = (line) =>
  line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim().replace(/^`|`$/g, ""));
const isRow = (line) => line.startsWith("|") && !/^\|\s*Test\s*\|/.test(line) && !/^\|[\s|:-]+\|$/.test(line);
const rowOf = (cells) => `| ${cells.join(" | ")} |`;
const closedAt = (lines) => {
  const at = lines.findIndex((line) => /^## Closed\b/.test(line));
  return at === -1 ? lines.length : at;
};
/** The row names the test: its full title, or the case id its title starts with. */
const sameTest = (cell, given) => cell === given || given.startsWith(`${cell} · `) || cell.startsWith(`${given} · `);

/** The test list's tests flat: [{ title, layer, file, steps: [title] }]. */
export const testsOf = (list) => list.files.flatMap((entry) => entry.tests.map((test) => ({ title: test.title, layer: entry.layer, file: entry.file, steps: test.steps.map(({ title }) => title) })));

/** `add` on the file's lines (\n-split): the new lines and the row added. */
export function addRow(lines, tests, { test, ticket, step, layer }, day = today()) {
  if (!test || !ticket || !step) refuse("add needs the test, --ticket and --step", USAGE);
  ticket = ticket.trim();
  if (!/^not filed$/i.test(ticket) && !/^question:\s*\S/i.test(ticket) && (/^question\b/i.test(ticket) || /\s/.test(ticket)))
    refuse(`--ticket "${ticket}" — a ticket id, "not filed", or "question: <what was asked, of whom>"`);
  layer = layer?.toLowerCase();
  if (layer && !LAYERS.includes(layer)) refuse(`--layer ${layer} — one of ${LAYERS.join(", ")}`);
  if ([test, ticket, step].some((text) => text.includes("|"))) refuse('a cell cannot hold "|" — the table would break');
  const found = tests.filter((each) => LAYERS.includes(each.layer) && (each.title === test || each.title.startsWith(`${test} · `)) && (!layer || each.layer === layer));
  if (!found.length) refuse(`no test titled "${test}" (or starting with "${test} · ")${layer ? ` in tests/${layer}/` : ""}`);
  const withStep = found.filter((each) => each.steps.includes(step));
  if (!withStep.length)
    refuse(
      `"${step}" is no step of ${found.length === 1 ? "that test" : "those tests"} — its step titles:`,
      found.flatMap((each) => [`${each.file} — ${each.title}`, ...each.steps.map((title) => `  "${title}"`)]),
    );
  const layers = [...new Set(withStep.map((each) => each.layer))];
  if (layers.length > 1) refuse(`the step is in tests of ${layers.join(" and ")} — name one with --layer`);
  const end = closedAt(lines);
  const duplicate = lines
    .slice(0, end)
    .filter(isRow)
    .map(cellsOf)
    .find(([cell, cellLayer = ""]) => sameTest(cell, test) && cellLayer.toLowerCase() === layers[0]);
  if (duplicate) refuse(`a row for ${duplicate[0]} (${duplicate[1]}) is already there — since ${duplicate[4]}, ${duplicate[2]}`);
  const row = rowOf([test, layers[0].toUpperCase(), ticket, step, day]);
  const out = [...lines];
  const header = out.findIndex((line, index) => index < end && /^\|\s*Test\s*\|\s*Layer\s*\|/.test(line));
  if (header === -1) {
    // No table yet: one above `## Closed` (or at the end).
    let at = end;
    while (at > 0 && out[at - 1] === "") at -= 1;
    out.splice(at, 0, "", ...ACTIVE_HEADER, row);
  } else {
    let after = header + 1;
    while (after < end && out[after].startsWith("|")) after += 1;
    out.splice(after, 0, row);
  }
  return { lines: out, row };
}

/** `close` on the file's lines: the row moved under `## Closed` with today and How. */
export function closeRow(lines, { test, how, layer }, day = today()) {
  if (!test || !how) refuse("close needs the test and --how", USAGE);
  how = how.trim();
  if (!HOWS.includes(how)) refuse(`--how "${how}" — one of: ${HOWS.join(" | ")}`);
  layer = layer?.toLowerCase();
  const end = closedAt(lines);
  const matches = lines.map((line, index) => ({ line, index })).filter(({ line, index }) => index < end && isRow(line) && sameTest(cellsOf(line)[0], test));
  const picked = layer ? matches.filter(({ line }) => (cellsOf(line)[1] ?? "").toLowerCase() === layer) : matches;
  if (!picked.length) refuse(`no active row for "${test}"${layer ? ` (${layer})` : ""}`);
  if (picked.length > 1) refuse(`${picked.length} active rows for "${test}" — name one with --layer`);
  const { line, index } = picked[0];
  const cells = cellsOf(line);
  const row = rowOf([...Array.from({ length: 5 }, (_, at) => cells[at] ?? ""), day, how]);
  const out = [...lines];
  out.splice(index, 1);
  let at = closedAt(out);
  if (at === out.length) {
    while (out.length && out.at(-1) === "") out.pop();
    out.push("", "## Closed", "", ...CLOSED_HEADER, row, "");
    return { lines: out, row };
  }
  let next = out.findIndex((text, i) => i > at && /^## /.test(text));
  if (next === -1) next = out.length;
  const header = out.findIndex((text, i) => i > at && i < next && /^\|\s*Test\s*\|/.test(text));
  if (header === -1) {
    let insert = next;
    while (insert > at + 1 && out[insert - 1] === "") insert -= 1;
    out.splice(insert, 0, "", ...CLOSED_HEADER, row);
  } else {
    at = header + 1;
    while (at < next && out[at].startsWith("|")) at += 1;
    out.splice(at, 0, row);
  }
  return { lines: out, row };
}

/** `list`: one line per active row — what it waits for and for how long. */
export function listRows(lines, day = today()) {
  return lines
    .slice(0, closedAt(lines))
    .filter(isRow)
    .map(cellsOf)
    .map(([test, layer, ticket = "", step, since = ""]) => {
      const at = Date.parse(since);
      const days = Number.isNaN(at) ? "?" : Math.floor((Date.parse(day) - at) / 86_400_000);
      const waits = /^question\b/i.test(ticket) ? `an answer — ${ticket}` : /^not filed\b/i.test(ticket) ? "the user's yes to file the bug" : `the fix of ${ticket}`;
      return `${test} (${layer}) · step "${step}" · waits for ${waits} · ${days} day(s), since ${since}`;
    });
}

/** The call's words: the command, the test (the words that are no option) and each --option's value. */
function readArgs(argv) {
  const [command, ...rest] = argv.filter((arg) => arg !== "--");
  const call = { command, words: [] };
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg.startsWith("--")) {
      const value = rest[index + 1];
      if (value === undefined || value.startsWith("--")) refuse(`${arg} needs a value`, USAGE);
      call[arg.slice(2)] = value;
      index += 1;
    } else call.words.push(arg);
  }
  call.test = call.words.join(" ").trim();
  return call;
}

async function main(argv, root = process.cwd()) {
  const call = readArgs(argv);
  if (!["add", "close", "list"].includes(call.command)) refuse(call.command ? `unknown command "${call.command}"` : "name a command", USAGE);
  const file = path.join(root, "specs", "known-bugs.md");
  if (!fs.existsSync(file)) refuse("no specs/known-bugs.md in this folder — run it from the test home");
  const raw = fs.readFileSync(file, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  if (call.command === "list") {
    const rows = listRows(lines);
    for (const line of rows) console.log(line);
    console.log(`known-bugs: ${rows.length ? `${rows.length} active row(s)` : "no active rows"}`);
    return;
  }
  const done = call.command === "add" ? addRow(lines, testsOf((await loadPack(root)).listTests()), call) : closeRow(lines, call);
  fs.writeFileSync(file, done.lines.join("\n").replace(/\n/g, eol));
  console.log(`${call.command === "add" ? "added" : "closed"}: ${done.row}`);
  if (call.command !== "close") return;
  const [test, , ticket] = cellsOf(done.row);
  const waiting = shownBlocked(blockedOn(root, { test, ticket }));
  if (!waiting.length) return;
  console.log(`waiting on it: ${waiting.length} Blocked case(s) — plan them again on the user's word (plans.md §Known bugs):`);
  for (const each of waiting) console.log(`  ${each}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    if (!(error instanceof Refused)) throw error;
    for (const line of error.extra) console.log(`  ${line}`);
    console.log(`known-bugs: ${error.message}`);
    process.exit(1);
  });
}
