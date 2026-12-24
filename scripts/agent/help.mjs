/**
 * Every npm script of the test home with its arguments and what it does — read on demand instead of a table the
 * agent would carry in an always-on rule.
 *
 *   npm run help                 every script, grouped
 *   npm run help -- verify auth  only the scripts whose name holds one of the words
 *
 * The rows are core's; the language pack words what is its own (`pack.helpRows`: the type check, the browsers, where
 * the API types land) — a pack that fails to load leaves core's words.
 */
import path from "node:path";
import { loadPack } from "../pack/index.mjs";

export const SCRIPTS = [
  ["Run tests", [
    ["test", "", "every layer of every app"],
    ["test:api · test:ui · test:e2e", "", "one layer of every app (never narrowed with --project)"],
    ["test:app", "-- <app>[,<app>…] [layer] [targets] [--with-browsers]", "one app or several; --with-browsers adds their @cross-browser / @responsive tests in Firefox, WebKit and the phone (installed when missing)"],
    ["test:feature", "-- <feature folder> [runner options]", "the feature folder's API and UI tests, every app (tests/<api|ui>/<app>/<area>/<feature>/)"],
    ["test:smoke · test:regression · test:flaky", "", "the stand smoke and the account checks + each feature's @smoke test · every @regression test (the product's merges since the last green run looked at first; a full green run becomes the last green run) · only @flaky ones"],
    ["test:visual · test:cross-browser · test:responsive", "", "the tests tagged @visual · @cross-browser · @responsive"],
    ["test:failed", "", "only the last run's failures and what it left unrun — to reproduce before a change, never the rerun after one (that is verify)"],
    ["test:shuffle", "[-- <seed>]", "every layer in a random order (files, and the tests in each) — finds tests that lean on each other's data; the seed is printed and kept in the run summary, the same seed repeats the order"],
    ["test:list", "[-- --json [<spec>…]]", "list the tests without running them; --json: the test list as data (scripts/pack/contracts.md) — titles, lines, tags, cases, steps, checks"],
  ]],
  ["Check", [
    ["verify", "-- <app> <spec[:line]…> [--also …] [--can-fail <spec>:<line>=<spoiled line>…] [--fresh-role <role…>] [--with-browsers]", "the gate, each new check proven able to fail, one run with --retries=0, one block of results (test-results/verify.json) and the summary to show (reports/test-result.md); --fresh-role: the role's saved sign-in aside for the run, back after it"],
    ["verify", "-- --restore", "put back what a cut-off verify left spoiled"],
    ["can-fail:pick", "[-- <spec…>] [--base <ref>]", "from the git diff: which changed tests need a --can-fail, and a ready spoiled line for each (confirm it is the main check)"],
    ["qa:gate", "", "the conventions, then the language's type check — after every change, before every commit; each finding says how to fix it"],
    ["qa:rules", "[-- plan|spec|page-object|code|home]", "what the gate refuses in that group, one line each — \"refuses <what> → <how it wants it>\" — read before writing; no group: the groups"],
    ["trace:read", "-- <test-results folder | trace.zip> [--all] [--aria]", "a red test's trace as text: its steps, the page's requests and console errors on one clock, what each step changed on the page (--aria: the whole tree), up to where it failed — read before any heal"],
    ["typecheck", "", "the type check only — the second half of the gate"],
    ["suite:coverage", "-- --app <app> [--table [--suite state/sources/suite-<folder>.json | --plan <plan>]]", "each TMS case: automated · to rework · not automated · inconsistent, and its proof — JSON, or --table: the /coverage table of a saved TMS folder or of one plan"],
  ]],
  ["Plan and write", [
    ["plan:block", "-- <plan> --title \"<title>\" [--tms <id>] [--owner API|UI|E2E] [--why …] [--role …] [--tag …] [--rules …] [--steps …] · -- <plan> --case|--bug state/sources/<id>.json · -- <plan> --new --title \"<feature title>\" [--app …] [--ticket …] [--cases …]", "a plan's next case block in the template's shape — from the call's words, or drafted from a saved TMS case or bug; --new: a new plan's header and empty sections, its targets and roles from the map"],
    ["plan:confirm", "-- <plan>", "the confirm the plan ends with — Will be written, the data, smoke and browsers lines, Not now (the cases kept out as \"not regression\" one row), \"Write these <n> now?\" — from the plan file"],
    ["plan:not-now", "-- <plan> <#> --status <status> --reason \"<why>\" [--searched \"<places>\"]", "move a block to Not now: the blocks after it and every #N of the plan and the map renumbered, the change log kept"],
    ["plan:log", "-- <plan> \"<what changed>\" [--cases <ids>] [--correction \"<case id> step <n> — <before> → <after>\" | \"<case id> — TMS mark: add|remove \\\"<mark>\\\" — <reason>\"]", "a change-log line, and with --correction a Manual case corrections line (a case's text, or its TMS regression mark)"],
    ["plan:review", "-- <plan> [--done \"<n> findings, each fixed or answered\"]", "what changed since the plan's last review (a re-review takes only that); --done writes its Review line"],
    ["case:texts", "-- <app> [--repo <product repo>] [--ref <ref>] [--path <folder>] [--feature <slug>]", "each quoted text of the planned cases looked for at the product's default branch (the map's product source:, else --repo) — a text found nowhere: the case may be outdated"],
    ["product:changes", "-- <app> [--since <YYYY-MM-DD>]", "what was merged into the app's product sources (the map's product source: lines) since its last green run, by ticket — appended to state/product-changes/<app>.md, before new blocks are planned"],
    ["known-bugs", "-- add <test or case id> --ticket <id | \"not filed\" | \"question: <what, of whom>\"> --step \"<step>\" [--layer …] · -- close <test or case id> --how \"<how>\" · -- list", "specs/known-bugs.md kept: a row only for a real test and one of its steps · a row moved to ## Closed with how it ended · the waits with their age"],
    ["blocked", "[-- --app <app>] [--json]", "every plan's Blocked lines in one list, first those with a sign their reason changed (the case it waits on is Blocked no more, its known bug's row closed, the map's ## Auth changed) — /blocked reads each; lifting is the user's call"],
    ["spec:draft", "-- <plan> <#>", "a test's skeleton from a filled case block"],
    ["api:types", "[-- <app>]", "the app's answer types from its contract"],
  ]],
  ["Apps, sign-in and data", [
    ["app:add", "-- <app>", "an app's own fixtures, after its map rows"],
    ["env:prepare", "-- NAME=<address> · -- --note \"<what>\" NAME… · -- NAME… · -- --tidy · -- --drop NAME", "create and fill .env without showing it: set a non-secret value · add empty entries the user fills · report filled/empty · lay .env out by app · remove a name no map row uses. A map name new to the GitHub workflow joins its env: too"],
    ["auth:check", "[-- <role>…]", "the empty login entries of .env, names only"],
    ["auth:sign-in", "-- <app> <role|all>", "sign roles in; sessions go to state/"],
    ["probe", "-- <app> <role> <path> [--wait \"<url part>\"] [--count \"<locator>\"…] [--texts \"<locator>\"…] [--testid] [--width <px>]", "a read-only look at a page as the role's saved session: counts, texts, test ids, the viewport width — masked"],
    ["screen:requests", "-- <app> <role> <path> --screen \"<name>\" [--wait \"<url part>\"] [--write]", "the screen's load requests as a screen-map entry, answers trimmed, people and secrets masked; --write: appended to state/screen-map/<app>.md"],
    ["stand:find", "-- <app> --in \"GET <path>\" --where \"<condition>\"", "every account × tenant searched for stand data before a case is blocked"],
    ["data:sweep", "", "put back what earlier runs left: the undo journal's undos, then AQA-marked leftovers"],
  ]],
  ["Report and browsers", [
    ["allure:report · allure:open", "", "build · open the Allure report"],
    ["browsers:install · browsers:install:all", "", "the browser the tests need · every browser"],
  ]],
  ["Agents", [
    ["agents:sync", "", "write the chosen agents' copies of agents/ — after an edit of a rule, skill, command or agents/mcp.json"],
    ["agents:use", "-- <claude|cursor|copilot>[,…]", "change which agents this test home works with"],
    ["kit:use", "-- python", "switch the test language of a test home that has no tests yet (package.json kit.language)"],
    ["help", "[-- <word>…]", "this list"],
  ]],
];

/** The script names an entry covers: "test:api · test:ui" → ["test:api", "test:ui"]. */
export const namesOf = (entry) => entry.split(" · ");

const command = (name) => (name === "test" ? "npm test" : `npm run ${name}`);

/** The rows with the pack's own words in place of core's: helpRows { "<names>": { args?, what? } }. */
const withPackWords = (rows = {}) => SCRIPTS.map(([group, entries]) => [group, entries.map(([names, args, what]) => [names, rows[names]?.args ?? args, rows[names]?.what ?? what])]);

function print(words, scripts) {
  const out = [];
  for (const [group, entries] of scripts) {
    const shown = entries.filter(([names]) => !words.length || words.some((word) => namesOf(names).some((name) => name.includes(word))));
    if (!shown.length) continue;
    out.push(group);
    for (const [names, args, what] of shown) {
      out.push(`  ${namesOf(names).map(command).join(" · ")}${args ? ` ${args}` : ""}`, `      ${what}`);
    }
    out.push("");
  }
  return out;
}

if (path.basename(process.argv[1] ?? "") === "help.mjs") {
  const words = process.argv.slice(2);
  const pack = await loadPack().catch(() => undefined);
  const lines = print(words, withPackWords(pack?.helpRows));
  console.log(lines.length ? lines.join("\n").trimEnd() : `No script named ${words.join(", ")} — npm run help lists them all.`);
}
