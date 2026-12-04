/**
 * qa:gate — the suite's conventions, checked before every commit (`npm run qa:gate`, then tsc). Every
 * problem is listed at once and says how to fix it; warnings never fail the gate. The test list is built once
 * through the language pack (scripts/pack/index.mjs) and every rule gets it in its context:
 * `rule(files, report, ctx)`, ctx = { testList, pack, routedTests }. Core's rules live by topic in this folder
 * (scripts/gate/) and read the plans, the map, git and the test list — never a test's source:
 *   layout.mjs    where plans and specs live
 *   specs.mjs     every test's scope tag; smoke one dependable test per feature
 *   support.mjs   the map's ```auth / ```app-wide blocks, one per app
 *   repeats.mjs   a scenario automated twice, a case in two features
 *   cases.mjs     a manual case automated whole or not at all: every scenario of it with its test; a Blocked one says where
 *                 the tests looked; browsers, phone and screenshots decided
 *   routes.mjs    one scenario, one owner, one test in its owner's folder (docs/Layer Routing Algorithm.md); a plan
 *                 says what its owner check found — an app with an API never left without API scenarios unsaid
 *   pointers.mjs  every rule and skill the code names exists in agents/, never in an agent's own copy
 *   agents.mjs    every agent's copy (.cursor/, .claude/, .mcp.json) matches agents/ — npm run agents:sync writes them
 *   leftovers.mjs a temporary artifact left behind: a debug, discovery, scratch or probe file
 *   advice.mjs    warnings: the report's config
 * Then the pack's own rules (`pack.gateRules` — for TypeScript scripts/pack/ts/gate/): what only the source tells.
 *
 * `npm run qa:rules -- <group>` (`check.mjs --rules <group>`) checks nothing: it prints what the gate refuses in that
 * group, one line per finding, "refuses <what> → <how it wants it>" — core's lines (said.mjs) and the pack's
 * (`pack.rulesSaid`). No group → the groups.
 */
import fs from "node:fs";
import path from "node:path";
import { loadPack } from "../pack/index.mjs";
import { createReport, ROOT } from "./context.mjs";
import { routedTests } from "./routes.mjs";
import { coreRules } from "./rules.mjs";
import { CORE_RULES_SAID, linesOf, RULE_GROUPS } from "./said.mjs";

const pack = await loadPack(ROOT);

const rulesAt = process.argv.indexOf("--rules");
if (rulesAt !== -1) {
  const group = process.argv[rulesAt + 1];
  if (!group || !RULE_GROUPS[group]) {
    if (group) console.log(`qa:rules: no group "${group}"`);
    console.log("npm run qa:rules -- <group> — what the gate refuses, one line per finding:");
    for (const [name, about] of Object.entries(RULE_GROUPS)) console.log(`  ${name.padEnd(12)} ${about}`);
    process.exit(group ? 2 : 0);
  }
  console.log(`qa:gate — what it refuses (${group}), each: refuses <what> → <how it wants it>`);
  for (const { what, how } of [...linesOf(group, coreRules, CORE_RULES_SAID), ...linesOf(group, pack.gateRules, pack.rulesSaid ?? {})]) console.log(`- refuses ${what} → ${how}`);
  process.exit(0);
}
// The gate's rules read the tests a spec runs: a test declared switched off (`declaredAs` — test.skip("…", …) /
// test.fixme("…", …) in TypeScript) is left out of their list, as it always was.
const listed = pack.listTests();
const testList = { ...listed, files: listed.files.map((entry) => ({ ...entry, tests: entry.tests.filter(({ declaredAs }) => !declaredAs) })) };
const files = pack.sourceGroups();
const ctx = { testList, pack };
ctx.routedTests = () => routedTests(ctx);
const report = createReport();
// A cut-off `npm run verify` leaves its spoiled lines listed here: a test checking a wrong value is never committed.
if (fs.existsSync(path.join(ROOT, "reports", "verify-spoils.json")))
  report.fail(null, "reports/verify-spoils.json — a cut-off `npm run verify` left spoiled lines in the specs: `npm run verify -- --restore` puts them back");
for (const rule of [...coreRules, ...pack.gateRules]) rule(files, report, ctx);

const specs = testList.files.filter((entry) => entry.layer).length;
console.log(`qa:gate — ${specs} spec(s), ${files.support.length} support file(s)`);
for (const warning of report.warnings) console.log(`! ${warning}`);
for (const failure of report.failures) console.log(`✗ ${failure}`);

if (report.failures.length > 0) {
  console.log(`\n${report.failures.length} problem(s) — fix them and run the gate again.`);
  process.exit(1);
}
console.log(`\nConventions hold${report.warnings.length ? ` (${report.warnings.length} warning(s) to weigh)` : ""}.`);
