import { core } from "../core.mjs";
import { factsOf, gateOf, linesOf } from "./facts.mjs";

const { read } = await core("gate/context.mjs");

/**
 * The simple rules — one line each, the TypeScript pack's (scripts/pack/ts/gate/patterns.mjs) in Python's words: a
 * group of files must not contain (`forbid`) or must contain (`require`) a pattern. Each reads the file's code without
 * its comments (`code`) or, by default, without its comments and the contents of its strings (`bare`: a call named in
 * a text is no call). `except` leaves out the files that are the rule's one allowed home; `when` applies the rule only
 * to files that contain that pattern; `warn` makes it a warning; `test` is a rule read from the file's facts instead.
 * Groups: python/files.mjs.
 *
 * Python has no `.only`: a test is focused by a plugin's marker (`pytest.mark.only` / `focus`), and the part of a test
 * after a step is skipped by `pytest.skip(…)` inside the step (≈ test.step.skip).
 */

/** The calls of `pytest.skip` written inside a test's step. */
const skipsInStep = (file) => {
  const steps = factsOf(file).tests.flatMap((test) => test.steps);
  return gateOf(file).calls.some((call) => ["pytest.skip", "skip"].includes(call.name) && steps.some((step) => call.line > step.line && call.line <= step.endLine));
};

const PATTERN_RULES = [
  // Specs read as what a person does and checks; everything else comes through fixtures.
  { in: ["specs"], forbid: /\bwait_for_timeout\s*\(|\btime\.sleep\s*\(|(?<![.\w])sleep\s*\(/, says: "waits a fixed time (wait_for_timeout, time.sleep) — wait for a state: a locator, a response, a URL" },
  // A check: expect(…), an assert, a poll(…), an answer taken through answer_to (it checks inside), or a rule of the
  // app's assertions.
  {
    in: ["specs"],
    require: /\b(?:expect\w*|poll|answers?_to(?:_on)?)\s*\(|\bassert\b|\bfrom\s+src\.assertions\.|\bimport\s+src\.assertions\./,
    says: 'checks nothing — add expect(…) or assert …, "<name>" in the step, on what a reader returns (answer_of, signed_in, toast_with) or what an app\'s rule from src/assertions/<app>/ finds',
  },
  { in: ["ui", "e2e", "smoke"], require: /\bwith\b[^\n:]*?(?<![.\w])step\s*\(/, says: "has no with step() — the report shows a browser test as the steps a person takes" },
  {
    in: ["specs"],
    forbid: /\bfrom\s+playwright\.(?:sync|async)_api\s+import\s+(?:\([^)]*\bexpect\b[^)]*\)|[^\n]*\bexpect\b)/,
    says: "imports expect from playwright.sync_api — from src.fixtures.<app>.test import test, expect (the app of its folder)",
  },
  // E2E may: a second role's browser context has its own page (agents/rules/specs.md).
  { in: ["ui", "smoke"], forbid: /(?<![.\w])[A-Z]\w*Page\s*\(/, says: "creates a Page Object itself — take it from its app's fixtures (src/fixtures/<app>/pages.py)" },
  { in: ["specs"], forbid: /\bos\.environ\b|\bos\.getenv\s*\(|(?<![.\w])getenv\s*\(|(?<![.\w])environ\s*[[.]/, says: "reads os.environ — settings come through fixtures and the config" },
  { in: ["specs"], text: "code", forbid: /["'][^"'\n]*\.env["']|\bdotenv\b/, says: "names the .env file — secrets and settings are never test assets" },
  { in: ["specs"], text: "code", forbid: /Bearer\s+eyJ[A-Za-z0-9\-._~+/]+|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/, says: "contains a token — credentials come from the auth fixtures" },
  { in: ["specs"], text: "code", forbid: /(?<![.\w])test(?:\.(?:skip|fixme))?\(\s*(?:\n\s*)?[rRuU]?["'][a-z]/, says: "a test title starts with a lowercase letter — titles read as sentences" },
  { in: ["specs"], text: "code", forbid: /(?<![.\w])step\(\s*(?:\n\s*)?[fFrRuU]{0,2}["'][a-z]/, says: "a step name starts with a lowercase letter — step names read as sentences" },
  {
    in: ["specs"],
    text: "code",
    forbid: /(?<![.\w])step\(\s*(?:\n\s*)?[fFrRuU]{0,2}(["'])[^"'\n]*\b(API|fixture|locator|payload|request|response)\b/,
    says: "a step name uses implementation words (API, fixture, locator, payload, request, response) — say what the person does",
  },
  // A test switched off says why; a known bug is marked with its ticket, so the report links it and says when it looks fixed.
  {
    in: ["specs"],
    forbid: /\bpytest\.mark\.xfail\b|\bpytest\.xfail\s*\(|(?<![.\w])xfail\s*\(/,
    says: 'marks a known bug in the test\'s code (pytest.mark.xfail) — list it in specs/known-bugs.md: the run marks the test itself, grey while it fails at its step (the verify skill (Heal), "A bug confirmed by hand")',
  },
  {
    in: ["specs"],
    text: "code",
    forbid: /\bpytest\.skip\(\s*\)|\bpytest\.mark\.skip\b(?!\s*\(\s*(?:reason\s*=|[rRuUfF]?["']))|\bpytest\.mark\.skipif\((?![^)]*\breason\s*=)|(?<![.\w])skip_if\(\s*[^,()]*(?:\([^()]*\)[^,()]*)*\)/,
    says: 'switches a test off without a reason — skip_if(condition, "<why>"); a known bug is a row of specs/known-bugs.md, an unstable test @flaky',
  },
  {
    in: ["specs"],
    forbid: /\bpytest\.mark\.(?:only|focus)\b/,
    test: skipsInStep,
    says: "focuses or skips part of the suite (pytest.mark.only, pytest.skip in a step) — a focused or skipped test passes without running as written; run one test with --grep or its file:line",
  },
  // An app under a path (https://host/shop) keeps it only with a relative address (src/setup/platforms.py url_of).
  { in: ["specs", "uiModels"], text: "code", forbid: /\.goto\(\s*[fFrR]?["']\//, says: 'opens an address from the host\'s root (goto("/…")) — an app under a path loses it: goto("./"), goto("orders/42")' },

  // Page Objects and components find and act; API clients build requests. Checks and steps are the spec's.
  {
    in: ["uiModels", "clients"],
    forbid: /(?<![.\w])expect\s*\(|\bassert\b|\bfrom\s+playwright\.sync_api\s+import\s+[^\n]*\bexpect\b/,
    says: "checks something (expect, assert) — it returns what it found; the spec decides what that means",
  },
  { in: ["uiModels", "clients"], forbid: /(?<![.\w])step\s*\(/, says: "uses with step() — steps belong in specs" },
  { in: ["uiModels", "clients"], forbid: /\bos\.environ\b|\bos\.getenv\s*\(|(?<![.\w])getenv\s*\(|(?<![.\w])environ\s*[[.]/, says: "reads os.environ — addresses and credentials come from fixtures" },
  { in: ["uiModels"], forbid: /\bwait_for_timeout\s*\(|\btime\.sleep\s*\(|(?<![.\w])sleep\s*\(/, says: "waits a fixed time (wait_for_timeout, time.sleep) — wait for a state" },
  {
    in: ["uiModels"],
    warn: true,
    forbid: /\.wait_for_url\s*\(|\.expect_navigation\s*\(/,
    says: "waits for the address — a client-side route changes it before the screen: wait for what the screen shows (the selected tab, the new heading)",
  },
  { in: ["uiModels"], forbid: /\bdatetime\.(?:now|utcnow|today)\s*\(|\bdate\.today\s*\(|\btime\.time\s*\(|\brandom\.\w+\s*\(|\buuid[14]\s*\(/, says: "makes test data (datetime.now, random) — data comes from generators" },
  { in: ["uiModels"], forbid: /\bexpect_screenshot\s*\(|\.to_have_screenshot\s*\(/, says: "compares screenshots — a visual check belongs in a spec" },
  // They hold locators, actions and readers of what is shown — nothing else (agents/rules/ui.md).
  {
    in: ["uiModels"],
    text: "code",
    forbid: /\.(?:expect_response|expect_request|expect_request_finished)\s*\(|\.(?:on|once|wait_for_event|expect_event)\(\s*["'](?:request|response|requestfinished|requestfailed)["']|\bcapture_requests\s*\(/,
    says: "listens to the network — data the screen gives no sign of: when_answered(self.page, paths, action) (src/setup/request_capture.py); a test checking requests or answers captures them itself",
  },
  {
    in: ["uiModels"],
    text: "code",
    forbid: /\badd_init_script\s*\(|\b(?:localStorage|sessionStorage)\b|\.add_cookies\s*\(|\bpage\.evaluate\w*\s*\(/,
    says: "prepares or probes the browser (init script, storage, cookies, page.evaluate) — that is setup: src/setup/<app>/, which an open…(…) may call",
  },
  {
    in: ["uiModels"],
    warn: true,
    forbid: /\.zfill\s*\(|\.[rl]just\s*\(|\.strftime\s*\(|\bbabel\.|\blocale\.|\bformat_(?:date|datetime|decimal|number|currency)\s*\(/,
    says: "formats a value — a reader returns the text as shown; the expected text comes from the app's display helper (src/assertions/<app>/display.py)",
  },
  {
    in: ["uiModels"],
    // A function or a value at the module's top level: its classes, the types its methods take and private names stay.
    test: (file) => gateOf(file).moduleNames.some(({ name, kind, typeLike }) => !name.startsWith("_") && (kind === "def" || (kind === "assign" && !typeLike))),
    says: "exports a function or a value — a Page Object or component file exports its class and the types its methods take; how a value is shown → src/assertions/<app>/display.py, request patterns and browser preparation → src/setup/<app>/",
  },

  // One home for each concern across all test code.
  {
    in: ["testCode"],
    except: /[\\/]src[\\/]reporting[\\/]/,
    forbid: /^\s*(?:import\s+allure\w*|from\s+allure\w*\s+import)\b|\ballure\./m,
    says: "calls Allure directly — links come from annotations (tms, issue), extra text from attach(…) of src/reporting/notes.py (agents/rules/code.md)",
  },
  { in: ["testCode"], except: /[\\/]src[\\/](logging|security)[\\/]/, forbid: /(?<![.\w])print\s*\(|\blogging\.(?:debug|info|warning|error|exception|basicConfig|getLogger)\b/, says: "writes to the console — use safe_logger (src/logging/safe_logger.py), never with secrets" },
  { in: ["testCode"], except: /[\\/]src[\\/]setup[\\/]app_wide\.py$/, forbid: /\badd_locator_handler\s*\(/, says: "closes an overlay itself — add it to the app-wide block of specs/project-map.md (dismiss: …)" },
  { in: ["testCode"], when: /\ballure\.attach\w*\s*\(|(?<![.\w])attach\s*\(/, require: /\bmask_secrets\b|\bsanitize|\bredact/, says: "attaches text without masking it — pass it through mask_secrets (src/reporting/readable_error.py)" },
  // A warning: missing stand data reported in the helper's words sorts under "stand data" and says where a person looks.
  {
    in: ["testCode"],
    except: /[\\/]src[\\/](reporting[\\/]|assertions[\\/]shared[\\/]stand_data\.py$)/,
    text: "code",
    warn: true,
    forbid: /stand data, see the plan|(?:expect\(|\bassert\b)[^\n]*["'][^"'\n]*\bstand data\b/i,
    says: "reports missing stand data with a plain error or expect — use stand_data_missing(…) / expect_stand_data(…) (src/assertions/shared/stand_data.py): the item, what is wrong, why the test needs it, where a person looks",
  },
  // A warning: the locale's own short month ("Sept" in en-GB) is seldom what the page shows.
  {
    in: ["testCode"],
    text: "code",
    warn: true,
    forbid: /\bformat_(?:date|datetime|skeleton)\([^)\n]*(?:MMM(?!M)|["']medium["'])[^)\n]*["']en_GB["']|\bformat_(?:date|datetime|skeleton)\([^)\n]*["']en_GB["'][^)\n]*(?:MMM(?!M)|["']medium["'])/,
    says: 'formats a short month the en-GB way ("Sept") — expected texts come from the app\'s display helper (src/assertions/<app>/), matched to what the page shows',
  },
  // A warning: strftime's names and locale.* follow the machine's language and zone — a laptop and CI give different texts.
  {
    in: ["testCode"],
    except: /[\\/]src[\\/](reporting|pages|components)[\\/]/,
    text: "code",
    warn: true,
    forbid: /\.strftime\(\s*[fFrR]?["'][^"'\n]*%[bBaAcxXp]|\blocale\.(?:setlocale|format_string|currency|str)\s*\(/,
    says: "formats by the machine's language and time zone (strftime, locale) — an expected date or number comes from the app's display helper, built on date_as_shown / number_as_shown (src/assertions/shared/display.py)",
  },
];

/** The file groups of a one-line rule → the group of `npm run qa:rules` its line is in, and who "it" is there. */
const SAID_GROUP = { specs: ["spec", "a spec"], api: ["spec", "a spec"], ui: ["spec", "a spec"], e2e: ["spec", "a spec"], smoke: ["spec", "a spec"], uiModels: ["page-object", "a Page Object or client"], clients: ["page-object", "a Page Object or client"], testCode: ["code", "test code"] };

/**
 * What the one-line rules refuse, for `npm run qa:rules` (scripts/gate/said.mjs) — each rule's own message split at
 * its first " — " into what it refuses and how it wants it, one line per group of `npm run qa:rules` it is in.
 */
export function patternRulesSaid() {
  return PATTERN_RULES.flatMap((rule) => {
    const [what, ...how] = rule.says.split(" — ");
    const groups = [...new Map(rule.in.map((name) => SAID_GROUP[name]).filter(Boolean).map(([group, holder]) => [group, holder]))];
    return groups.map(([group, holder]) => ({ group, what: `${/^(a|an|the) /.test(what) ? "" : `${holder} that `}${what}${rule.warn ? " (warning)" : ""}`, how: how.join(" — ") || "(see the message)" }));
  });
}

function checkPatterns(files, report) {
  for (const rule of PATTERN_RULES) {
    const targets = new Set(rule.in.flatMap((group) => files[group]));
    for (const file of targets) {
      if (rule.except?.test(file)) continue;
      const content = rule.text === "code" ? gateOf(file).code : gateOf(file).bare;
      if (rule.when && !rule.when.test(content)) continue;
      const broken = rule.require ? !rule.require.test(content) : Boolean(rule.forbid?.test(content) || rule.test?.(file));
      if (broken) (rule.warn ? report.warn : report.fail)(file, rule.says);
    }
  }
}

/**
 * State at a module's top level lives as long as its worker and is shared by every test the worker runs — an order
 * between tests nobody sees: a name a function rebinds through `global`, or a list, dict or set the file changes in
 * place. A read-only memo (of a file, of the map) says so on its line: `# memo: <what>`. src/reporting/ runs in the
 * runner, once per run, and is left out.
 */
const MEMO = /#\s*memo:\s*\S/;
const STATE_GOES =
  "shared by every test its worker runs. Keep it in the test (a value built in it), a fixture (src/fixtures/<app>/data.py) or, for a stand lookup, once_per_worker; " +
  "a read-only memo of a file or the map says so on its line: # memo: <what> (agents/rules/specs.md §Isolation and shared state)";

function checkModuleState(files, report) {
  for (const file of files.testCode.filter((each) => !/[\\/]src[\\/]reporting[\\/]/.test(each))) {
    const facts = gateOf(file);
    const lines = linesOf(read(file).replace(/\r\n?/g, "\n"));
    const topLevel = new Map(facts.moduleNames.filter(({ kind }) => kind === "assign").map((each) => [each.name, each]));
    const reported = new Set();
    for (const { name, line } of facts.globals) {
      const at = topLevel.get(name)?.line ?? line;
      if (reported.has(name) || MEMO.test(lines[at] ?? "")) continue;
      reported.add(name);
      report.fail(file, `line ${at}: a top-level global ${name} — ${STATE_GOES}`);
    }
    for (const { name, line, container } of topLevel.values()) {
      if (!container || reported.has(name) || MEMO.test(lines[line] ?? "")) continue;
      const changed = facts.mutations.find((each) => each.name === name && each.line !== line);
      if (changed) report.fail(file, `line ${line}: ${name}, a top-level ${container} changed on line ${changed.line} — ${STATE_GOES}`);
    }
  }
}

export const patternRules = [checkPatterns, checkModuleState];
