/**
 * product:changes — before a feature's plan changes: what was merged into the product since the tests were last
 * green? Lists the commits of each `product source:` of the app (its ```app-wide block in specs/project-map.md) since
 * that day, grouped by the ticket keys their subjects name, and appends them to state/product-changes/<app>.md — the
 * gate reads that file's newest `## <YYYY-MM-DD>` to see the product was looked at before new blocks were planned.
 *
 *   npm run product:changes -- <app> [--since <YYYY-MM-DD>]
 *
 * --since   the day to look from. Without it: the app's last green run (state/last-green.json), else the last look
 *           (the newest entry of state/product-changes/<app>.md); neither → refused, asking for --since.
 * Each repo is fetched (`git fetch -q origin`, with a timeout) and read at its ref — never its working tree. A repo
 * missing or unreadable is one line, never a failure: with no source read nothing is written (the plan then says
 * `- Product source: none — <why>`).
 *
 * Appends `## <today> — since <day>: <keys | none>`, then one line per key `- SHOP-123 — <latest subject> (<n>
 * commits, latest <day>; <repos>) · on the stand: ?` (commits naming no key on one `- no ticket key — …` line).
 * Ticket keys: scripts/agent/product-since.mjs ticketKeyPattern. Writes only state/product-changes/<app>.md.
 * Exit: 0 done (or nothing readable) · 1 a wrong call.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dayOf, lastGreenDays, lastLookDay, mergesOfSources, productSourcesOf, ticketKeyPattern } from "./product-since.mjs";

const USAGE = "npm run product:changes -- <app> [--since <YYYY-MM-DD>]";
const plural = (n) => `${n} commit${n === 1 ? "" : "s"}`;

/** The block appended for one look: its lines. */
export function blockOf(today, since, merges) {
  const { keyed, unkeyed } = merges;
  return [
    `## ${today} — since ${since}: ${keyed.length ? keyed.map(({ key }) => key).join(", ") : "none"}`,
    ...(keyed.length || unkeyed.length ? [""] : []),
    ...keyed.map(({ key, subject, count, latest, repos }) => `- ${key} — ${subject} (${plural(count)}, latest ${latest}; ${repos.join(", ")}) · on the stand: ?`),
    ...(unkeyed.length ? [`- no ticket key — ${unkeyed[0].subject} (${plural(unkeyed.length)}, latest ${unkeyed[0].date})`] : []),
  ];
}

function main(args, root = process.cwd()) {
  const refuse = (message) => {
    console.log(`product:changes: ${message}\n  ${USAGE}`);
    process.exit(1);
  };
  const flag = (name) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const app = args.find((arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!app) refuse("name the app");
  const sources = productSourcesOf(root, app);
  if (!sources.length) refuse(`${app} has no \`product source:\` line — add \`product source: <repo relative to the test home> [<folder>] [<ref>]\` to its \`\`\`app-wide block in specs/project-map.md`);
  const since = flag("since") ?? lastGreenDays(root)[app] ?? lastLookDay(root, app);
  if (!since) refuse(`no green run or earlier look kept for ${app} — name the day with --since <YYYY-MM-DD>: the feature's last full green run`);
  // A day (--since, the last look), or the moment the last green run started (state/last-green.json).
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(since)) refuse(`--since ${since} — a day as YYYY-MM-DD`);

  const merges = mergesOfSources(sources, since, { timeout: 60_000, keyPattern: ticketKeyPattern(root) });
  for (const { name, error, fetched } of merges.sources) {
    if (error) console.log(`${name}: not read — ${error}`);
    else if (!fetched) console.log(`${name}: not fetched — read as it is locally`);
  }
  if (merges.sources.every(({ error }) => error)) {
    console.log(`Nothing written — no product source of ${app} could be read here; say so in the plan: \`- Product source: none — <why>\``);
    return;
  }
  const block = blockOf(dayOf(new Date()), since.slice(0, 10), merges);
  const file = path.join(root, "state", "product-changes", `${app}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.writeFileSync(file, `${before}${before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : ""}${block.join("\n")}\n`);
  console.log(block.join("\n"));
  const at = merges.sources.filter(({ error }) => !error).map(({ name, ref, sha }) => `${name} ${ref} ${sha}`);
  console.log(`\nwritten to state/product-changes/${app}.md (${at.join(", ")})`);
  console.log("Next — one run of the feature's existing tests (npm run test:feature -- <feature>): red → triage or refresh first");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2).filter((arg) => arg !== "--"));
