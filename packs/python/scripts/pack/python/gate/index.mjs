/**
 * The Python pack's gate rules (scripts/pack/contracts.md, `gateRules`): what only a spec's or a support file's source
 * tells, run by `qa:gate` after core's rules, each as `rule(files, report, ctx)` — `files` the pack's source groups
 * (python/files.mjs), `ctx` the test list, the pack and the routed tests core matched. Facts come from one call of
 * read_source.py (facts.mjs); the rules judge them and keep the TypeScript pack's words, Python's names put in.
 *   patterns.mjs  one-line rules: what specs, Page Objects, clients and all test code may not do; no state at a
 *                 module's top level that its tests share
 *   layout.mjs    where support code lives: one home per kind, an app's code under it, its own fixtures, app boundaries
 *   specs.mjs     a tag anywhere in a spec, quarantine reasons, locks, hooks, mocks, case links, a skeleton left,
 *                 an @test pytest never collects
 *   support.mjs   the fixture chain, each app's conftest, roles from the map, a sweep for every disposable fixture,
 *                 baseline periods
 *   models.mjs    Page Objects and components: size, state, second names, unused members, siblings repeating their base
 *   repeats.mjs   copied lines, the same code in two apps
 *   routes.mjs    a routed test's body against its scenario's routes (docs/Layer Routing Algorithm.md)
 *   reading.mjs   a UI test reads as its case: no data shaped in the spec, a step is one action and its checks
 *   advice.mjs    warnings: size, readability, pyproject.toml
 */
import { packAdviceRules } from "./advice.mjs";
import { packLayoutRules } from "./layout.mjs";
import { modelRules } from "./models.mjs";
import { patternRules } from "./patterns.mjs";
import { readingRules } from "./reading.mjs";
import { packRepeatRules } from "./repeats.mjs";
import { packRouteRules } from "./routes.mjs";
import { packSpecRules } from "./specs.mjs";
import { packSupportRules } from "./support.mjs";

export { sourceTexts } from "./facts.mjs";

export const gateRules = [...patternRules, ...packLayoutRules, ...packSpecRules, ...packSupportRules, ...modelRules, ...packRepeatRules, ...packRouteRules, ...readingRules, ...packAdviceRules];

/**
 * Each rule of the TypeScript pack (scripts/pack/ts/gate/) and its Python twin, by function name — the same name when
 * the rule is ported (bin/test/python-gate.test.mjs holds every TypeScript rule to a twin here), and the rules only
 * Python needs. None of the TypeScript rules is left without a twin.
 */
export const PARITY = {
  ported: [
    "checkPatterns", "checkModuleState", "checkSupportFolders", "checkAppBoundaries", "checkSourceLayout", "checkTags", "checkSmokeGroups", "checkRepeatedSetup", "checkLocks",
    "checkQuarantineReasons", "checkHooksAndRunMode", "checkUiSpecs", "checkMocks", "checkCaseLinks", "checkSessionEndings", "checkKnownBugs", "checkDraftLeftovers", "checkFixtureChain",
    "checkRolesFromMap", "checkSweeps", "checkBaselinePeriods", "checkAppFixtureNames", "checkModels", "checkCopiedLines", "checkRouteBodies", "readsAsItsCase", "checksInStep",
    "adviseCodeWeight", "adviseReadability", "adviseStructure", "adviseTunedFiles",
  ],
  // pytest sees an app's fixtures only through tests/<layer>/<app>/conftest.py: TypeScript imports them in the spec.
  // pytest collects only the names pyproject.toml says (python_functions, python_classes): TypeScript has no such names.
  pythonOnly: ["checkAppConftests", "checkCollected"],
  // Ported, but no shared case can run in both packs: the finding names a file or setting only one language has.
  pythonFormOnly: { adviseTunedFiles: "tsconfig.json and playwright.config.ts are pyproject.toml here: the fix names another file and other settings" },
};
