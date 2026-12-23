/**
 * What the gate refuses, before writing — `npm run qa:rules -- <group>` prints one line per finding a rule gives,
 * "refuses <what> → <how it wants it>". Core's rules say theirs here, keyed by the rule's function name; the language
 * pack says its own through `pack.rulesSaid` (scripts/pack/contracts.md). `bin/test/rules-said.test.mjs` holds every
 * rule of core and of both packs to a line here, so a rule changed or added changes its line too.
 */

/** The groups a line belongs to, and what each covers. */
export const RULE_GROUPS = {
  plan: "plans: where they live, whole cases, owners and routes, TMS cases, reviews, the screen map before new blocks",
  spec: "specs: placement, tags and scope, smoke, locks (the plan's too), hooks, mocks, case links, a test against its route, a test that reads as its case",
  "page-object": "Page Objects, components and API clients",
  code: "all test and support code: fixtures, the support layout, copies, top-level state, reports, stand data, size",
  home: "the test home: the map's blocks, sessions, agents' copies, pointers, leftovers, config advice",
};

/** `[what, how]` pairs of one group → the lines of a rule. */
export const saidIn = (group, pairs) => pairs.map(([what, how]) => ({ group, what, how }));

export const CORE_RULES_SAID = {
  checkPlans: saidIn("plan", [
    ["a plan flat in specs/, at another depth, in a folder not kebab-case or generic, or not named after its folder", "specs/<app>/<area>/<feature>/<feature>.md (or <feature>-<more>.md); a journey specs/e2e/<app>/<area>/<journey>.md"],
    ["an app folder of specs/ that holds no plan", "the empty folder removed"],
  ]),
  checkSpecPlacement: saidIn("spec", [
    ["a spec at another depth, in a folder not kebab-case, without its layer's suffix or not named after its feature folder", "tests/<layer>/<app>/<area>/<feature>/<feature><suffix> (or <feature>-<group><suffix>); a journey tests/e2e/<app>/<area>/<journey><suffix>"],
    ["a smoke file besides the template's stand and sign-in checks", "a feature joins smoke with one of its own API or UI tests tagged @smoke"],
  ]),
  checkPlatformFolders: saidIn("spec", [["a spec or plan in an app folder the map does not list", "the app's rows in specs/project-map.md §Apps and services first — otherwise its tests run in no project"]]),
  checkSessionFiles: saidIn("home", [["a saved browser session outside state/", "sessions kept only in the git-ignored state/"]]),
  checkScopeTags: saidIn("spec", [["a test with no scope tag", "@regression, or a quarantine @wip / @flaky"]]),
  checkSmokeTests: saidIn("spec", [["a smoke test quarantined, not @regression, run as a further role, or a second one for its feature", "one dependable test per feature, tagged @smoke and @regression, as the app's first account"]]),
  checkMapBlocks: saidIn("home", [["an ```auth or ```app-wide block without platform:, two for one app, naming an app the map lacks, or a sign-in like: that loops or points nowhere", "one block per app starting platform: <app>; sign-in like: an app with an ```auth block of its own"]]),
  checkCaseTwice: saidIn("spec", [
    ["a scenario automated twice (a test written before routing: warning)", "one scenario, one test in its owner's folder; a case of several obligations split into scenarios \"<case id> · S<n> · <what it proves>\""],
    ["a case automated in two features", "a case another feature automates is a Not now \"Covered by <its spec>\" line, never written again"],
  ]),
  checkPlannedLocks: saidIn("spec", [["a test without a lock its plan's - Locks: line gives its case", "the lock declared on the test or its describe before the first run (specs.md §Isolation and shared state)"]]),
  checkWholeCases: saidIn("plan", [
    ["a test linking a case its plan keeps in Not now", "a case written whole or not at all: the link dropped, or every step covered and the case out of Not now"],
    ["a case written in part — a ready scenario without its test while others link the case", "the scenario written, or the case in Not now and its tests' links dropped"],
  ]),
  checkBrowsersPhoneScreens: saidIn("plan", [["a plan with UI cases and no browsers: / phone: / screenshots: decision, or a tag the decision does not name", "## Browsers, phone, screenshots from the probe of live-app.md, each line naming its cases (#N @cross-browser — why) or none — <what was checked>"]]),
  checkBlockedSearched: saidIn("plan", [["a Blocked line that does not say where the tests looked (warning)", "the reason ends · searched: <place> (<result>); … or · searched: none (<why>)"]]),
  checkBugClaimSourced: saidIn("plan", [["a Blocked line added on the branch calling it a bug (possible bug, the stand is wrong) whose searched: lacks a ticket or a product file", "· searched: <the ticket that decided it, its comments>; <the product file or its own test> — read first (the verify skill, \"When the stand differs\")"]]),
  checkBugWatched: saidIn("plan", [
    ["a Blocked line added on the branch on a bug that names no known-bugs row watching it (its case id or ticket)", "write the case and let its test wait grey (npm run known-bugs -- add); Blocked only when the bug hides what later steps need, naming the row (plans.md §Known bugs)"],
    ["a section of specs/known-bugs.md, changed now, beside its two tables", "a bug no test watches goes to the tracker only"],
  ]),
  checkPlanPlaceholders: saidIn("plan", [["a plan with a ready case still holding a <…> of the template", "each filled from the live check and the sources, or its line dropped"]]),
  checkScreenMap: saidIn("plan", [["a plan typed now with new ready UI/E2E blocks and no screen map written since its change", "the live walk writes state/screen-map/<app>.md (live-app.md §The screen map) before the confirm"]]),
  checkProductLooked: saidIn("plan", [["a plan typed now with new ready blocks and the product not looked at since its change (an app with a product source)", "npm run product:changes -- <app> before the blocks, then one run of the feature's existing tests; no source readable here → - Product source: none — <why>"]]),
  checkDraftedFromSource: saidIn("plan", [["a TMS case block typed by hand in a plan built from TMS cases, a new plan of TMS cases without - Cases:, a block drafted from another case's source", "npm run plan:block -- <plan> --case state/sources/<id>.json; the header's - Cases: <TMS> <links> | none"]]),
  checkAnswerSteps: saidIn("plan", [["a step reading the server's answer itself with no - Answer steps: owner, an owner the plan lacks, or a step the line does not list", "- Answer steps: <n>, <n> — API: … (an API scenario of the case) | UI check: … (the block listens to it) | none: <why>"]]),
  checkRouteSteps: saidIn("plan", [
    ["a Route (step n) on a step the block does not have; no-request or screen-only on a step acting on a label the API brief ties to a call", "the case's own step numbers; an intercept route of that call, or the brief's line corrected"],
    ["an intercept route on a step that only looks (warning)", "the route on the step whose action sends the request; the looking step no-request · screen …"],
  ]),
  checkCoveredBy: saidIn("plan", [["a new Not now Covered by naming a block that is not ready, a file that is not here, or a test that does not link the case", "Covered by #N (a ready block) | <spec path> | <spec path> — the same as <id> (a test of it links that case)"]]),
  checkMarkedPlanned: saidIn("plan", [["a plan of TMS cases with no - Marked: line while the map names the TMS regression mark; a marked case with neither a block nor a Not now line", "- Marked: <the set's cases carrying the mark> | none under - Cases:; for each a block (plan:block --case) or a Not now line with its reason"]]),
  checkPersonalData: saidIn("plan", [["a person's e-mail, id or personnel number in a plan's new lines", "\"the run account\" / \"<customer>\"; the value stays in .env or on the stand"]]),
  checkExampleCorrections: saidIn("plan", [["an example value tested by its criterion whose case ## Manual case corrections does not name", "<case id> step <n> — data \"<the case's value>\" → \"<the criterion>\" (npm run plan:log -- <plan> … --correction …)"]]),
  checkPlanReview: saidIn("plan", [["more than 8 ready scenarios with no independent review or changed after it; a part with more than 8 new ready scenarios", "/review <plan> in a new chat, then - Review: independent <date> — …; a plan in parts: at most 8 a part"]]),
  checkP3Postponed: saidIn("plan", [["a ready P3 case (warning)", "Not now Postponed \"P3, low value / low risk\", unless the user chose it"]]),
  checkApiBrief: saidIn("plan", [["a call the ## API brief names that no route sends and no Not now line names", "a route for it, a Not now Gap line, or a mark on its brief line that only setup, cleanup or a lookup makes it"]]),
  checkLaterScreenOnly: saidIn("plan", [["a value shown after an earlier answer, routed screen-only", "no-request · screen … on that step, its fields or check on the answer's own route"]]),
  checkRuleProofs: saidIn("plan", [["a check: rule whose - Rules: line says no strength", "`<rule>` (exact | invariant | consistency | structure) — where it is written"]]),
  checkOwners: saidIn("plan", [["a plan without its ## Owners - found: line, or an app with an API whose plan says no reason for API 0", "- found: UI <n> · API <n> · E2E <n> — <why>; API 0: none · other inputs: <why> · access: <why> · contract: <why>"]]),
  checkPlanRoutes: saidIn("plan", [["a ready scenario without Level: or Route:, planned on two layers, several routes unlabelled, a route off the formula, or a route its owner cannot have", "one owner, one - Route: (or - Route (step <n>): per step) as docs/Layer Routing Algorithm.md §7"]]),
  checkTestRoutes: saidIn("spec", [["a test outside the folder of its scenario's owner (the plan's Level)", "one scenario, one test, in tests/<owner>/"]]),
  checkPointers: saidIn("home", [["a pointer to a rule or skill that does not exist, or to an agent's own copy", "agents/rules/<name>.md or agents/skills/<name>/ — one that exists"]]),
  checkAgentCopies: saidIn("home", [["an agent's copy that differs from agents/", "npm run agents:sync"]]),
  checkPackTexts: saidIn("home", [["a {{pack:…}} marker the pack has no section for, a section no marker takes, a rule's globs missing", "every {{pack:<name>}} with its <!-- pack:<name> --> section in the pack's texts"]]),
  checkLeftovers: saidIn("home", [["a temporary artifact left (a debug, discovery, scratch or probe file)", "what it found moved to its home, the file deleted; kept on purpose → named after what it does"]]),
  adviseTunedFiles: saidIn("home", [["a report config that sorts no failure by its likely cause (warning)", "categories from scripts/report/report-categories.mjs in the exported config"]]),
};

/**
 * The lines of every rule — core's and the pack's — of one group, in the gate's order: [{ what, how }]. `rules` the
 * functions the gate runs, `said` their lines by name; a rule without a line gives none (the kit's test fails it).
 */
export function linesOf(group, rules, said) {
  return rules.flatMap(({ name }) => (said[name] ?? []).filter((line) => line.group === group));
}
