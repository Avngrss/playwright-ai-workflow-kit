/**
 * What the Python pack's gate rules refuse, for `npm run qa:rules -- <group>` (`pack.rulesSaid`, scripts/pack/contracts.md):
 * the TypeScript pack's lines (scripts/pack/ts/gate/said.mjs) in Python's names, keyed by the rule's function name — the
 * one-line rules' lines from their own messages (patterns.mjs). A rule changed or added here changes its line too:
 * `bin/test/rules-said.test.mjs` holds every rule of `gateRules` to a line.
 */
import { core } from "../core.mjs";
import { patternRulesSaid } from "./patterns.mjs";

const { saidIn } = await core("gate/said.mjs");

export const rulesSaid = {
  checkPatterns: patternRulesSaid(),
  checkModuleState: saidIn("code", [["state at a module's top level that its tests share (a global, a list, dict or set the module changes)", "a value built in the test, a fixture, once_per_worker for a stand lookup; a read-only memo says # memo: <what>"]]),
  checkSupportFolders: saidIn("code", [["a support folder naming no app of the map, or an app with no fixtures of its own", "src/<kind>/<app>/ for an app of specs/project-map.md; npm run app:add -- <app> creates its fixtures"]]),
  checkAppBoundaries: saidIn("code", [["one app's code importing another app's, a test taking test from the shared chain, shared code importing an app's code", "an app uses its own code and the shared folders; from src.fixtures.<app>.test import test, expect"]]),
  checkSourceLayout: saidIn("code", [["a file of src/ outside the support-code layout (utils/, helpers/ or another folder)", "api/clients/<app>/*_client.py, pages/<app>/*_page.py, components/<app>/*_component.py, data/…, assertions/…, setup/, fixtures/ (agents/rules/code.md)"]]),
  checkTags: saidIn("spec", [
    ["a tag not registered", "a tag of specs/project-map.md §Allowed tags, registered with its \"apply when\" first"],
    ["a layer tag @api / @ui / @e2e (warning)", "none — the folder tests/<layer>/ says the layer"],
    ["a smoke spec without @smoke, or with @regression", "the template's smoke carries @smoke only"],
  ]),
  checkSmokeGroups: saidIn("spec", [["an E2E journey in smoke, a whole @describe tagged @smoke", "a feature's smoke is one API or UI test, tagged on its own"]]),
  checkRepeatedSetup: saidIn("spec", [["the same Setup call in several tests", "a fixture of the app (src/fixtures/<app>/data.py, or pages.py through a Page Object), taken as a parameter"]]),
  checkLocks: saidIn("spec", [["a lock not in kebab-case or not registered", "a lock named after the state it protects, in specs/project-map.md §Shared state (test locks)"]]),
  checkQuarantineReasons: saidIn("spec", [["@wip / @flaky without its reason", "`# <tag>: <cause> — <ticket or plan note>` above the test"]]),
  checkHooksAndRunMode: saidIn("spec", [["a class or module fixture without serial mode, serial mode without one, mode=\"default\", a UI sign-in in an autouse fixture", "independent tests (a lock for a shared state); shared fixtures only with mode=\"serial\" on @describe(…); @use(role=…)"]]),
  checkUiSpecs: saidIn("spec", [["a screenshot compare without @visual; one page opened the same way in several tests", "@visual registered first; an autouse fixture of their class opens it"]]),
  checkMocks: saidIn("spec", [["a server response mocked out of the spec, or without why", "page.route in the spec with `# mocked: <why the real state is unreachable>`"]]),
  checkCaseLinks: saidIn("spec", [
    ["a TMS link that is not a URL", "the case's full URL, from the template of specs/project-map.md §Test cases (TMS)"],
    ["spelled case URLs, a test not named after its case, a plan of TMS cases whose tests link none (warnings)", "tms = case_links(<folder>), annotation=tms(<case id>), title \"<case id> · <case title>\" / \"<case id> · S<n> · <what it proves>\""],
  ]),
  checkSessionEndings: saidIn("spec", [["a session ended (sign-out, password change, sessions ended) on the shared one", "@use(session=\"own\"), or \"signed-out\" then sign_in()"]]),
  checkKnownBugs: saidIn("spec", [["a specs/known-bugs.md row (above ## Closed) naming no test, a wrong layer, no ticket or step, a question that asks nothing", "a row whose Test is a test's title, Layer API | UI | E2E, its Ticket (an id, not filed, or question: <what, of whom>) and the step it fails at — npm run known-bugs -- add"]]),
  checkDraftLeftovers: saidIn("spec", [["a spec:draft skeleton left (a # Route: or # expect: comment, an unnamed step)", "every step written and named"]]),
  checkCollected: saidIn("spec", [["an @test function or a class of them pytest never collects (its name off python_functions / python_classes)", "the name renamed to the pattern pyproject.toml gives"]]),
  checkFixtureChain: saidIn("code", [["a fixture chain out of order — the entry not exporting test and expect, the root conftest not registering the plugin and each layer after the one it builds on, Page Objects wired outside pages.py", "pytest_plugins = [\"src.reporting.plugin\", \"src.fixtures.<layer>\", …] in chain order; Page Objects in pages.py"]]),
  checkAppConftests: saidIn("code", [["an app's tests without the conftest that takes its data and pages fixtures", "from src.fixtures.<app>.data import * and from src.fixtures.<app>.pages import * (npm run app:add -- <app> writes it)"]]),
  checkRolesFromMap: saidIn("code", [["roles written into code", "auth_config().roles / default_role, from specs/project-map.md §Auth"]]),
  checkSweeps: saidIn("code", [["a disposable fixture without its undo or sweep entry; a cleanup.add that changes the stand (warning); a sweep entry naming no app", "cleanup.undo(<client>.…_undo(…)), or an entry of src/data/sweeps.py with platform=\"<app>\""]]),
  checkBaselinePeriods: saidIn("code", [["a baseline period still open, or without its full sign-off", "a closed period with signed_off={\"on\": …, \"by\": …, \"how\": …}"]]),
  checkAppFixtureNames: saidIn("code", [["an app's fixture named as a shared one", "a name of its own — the shared one keeps sign-in, error capture, overlays, cleanup"]]),
  checkModels: saidIn("page-object", [
    ["a Page Object or component member no test uses", "deleted until a test needs it"],
    ["a model over its size guide, a field that changes, a second name for a locator, a method its siblings repeat (warnings)", "locators, actions and readers only, every field set once in __init__, one name per locator, the base doing what pages built alike share"],
  ]),
  checkCopiedLines: saidIn("code", [["the same lines copied in a file, across files or across apps", "one thing in its home (agents/rules/code.md \"No repeats\"); what no app owns, one copy in a shared home"]]),
  checkRouteBodies: saidIn("spec", [["a routed test whose body does not do what its route says — the action's answer not taken through answer_to, its check / sent / query / status missing, a read the route does not name", "answer_to(<answer path>, lambda: <page>.<action>(…), has= | check= | sent= | query= | status=); an API test calls its route's rule and status"]]),
  readsAsItsCase: saidIn("spec", [
    ["data shaped in a UI or E2E test", "an action of the case is a Page Object method; a block is one check of its read() against shown_<block>(…) in src/assertions/<app>/"],
    ["a step of too many statements (warning)", "a step is one action of the case and its checks"],
  ]),
  checksInStep: saidIn("spec", [
    ["an expect or assert inside an app's assertion rule (src/assertions/<app>/)", "the rule returns what it found; the step checks it, or answer_to's check= takes it"],
    ["a check hidden in a helper (warning)", "answer = answer_of(…) then assert answer.status == 200, answer.says; expect(toast_with(…)).to_be_visible() in the step"],
  ]),
  adviseCodeWeight: saidIn("code", [["a spec, test, client or setup file over its size guide, try/finally in a spec, a dated comment, an unused module-level name (warnings)", "repeats folded, cleanup.undo(…), history in the plan's change log, one client per API area"]]),
  adviseReadability: saidIn("spec", [["a check without a name, a comment of more than 2 lines (warnings)", "expect(x, \"<what the user sees>\") / assert x == y, \"<what the user sees>\"; the why in 1–2 lines"]]),
  adviseStructure: saidIn("spec", [["a lookup with next(…) without a default, an app address with a query built in the spec (warnings)", "the helper that fails with a readable message; a typed open(…) of the Page Object"]]),
  adviseTunedFiles: saidIn("home", [["pyproject.toml whose type check passes unused imports or variables, or that turns the local retry off (warnings)", "reportUnusedImport and reportUnusedVariable = \"error\" in [tool.pyright]; no --aqa-retries=0 in addopts"]]),
};
