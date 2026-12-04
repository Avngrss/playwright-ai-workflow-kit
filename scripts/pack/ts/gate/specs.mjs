import fs from "node:fs";
import path from "node:path";
import { at, read, rel, uncommitted } from "../../../gate/context.mjs";
import { CASE_PREFIX } from "../../../gate/plans.mjs";
import { KEBAB, LAYER_TAGS, registered, registeredTags } from "../../../gate/specs.mjs";
import { closeOf, locksOf, statementsOf, tagsOf, testsOf } from "../reader.mjs";

/**
 * What a spec's source declares beyond its tests' list entries (scripts/gate/specs.mjs reads those): a tag anywhere in
 * the file, its quarantine reasons, hooks, mocks and case links, locks, a Setup repeated — and no skeleton left.
 */

function checkTags(files, report) {
  const allowed = registeredTags();
  for (const spec of files.specs) {
    for (const tag of tagsOf(read(spec))) {
      if (!allowed.has(tag)) report.fail(spec, `tag ${tag} is not registered — add it to specs/project-map.md §Allowed tags with its "apply when" first`);
    }
  }

  // The layer tag is advice for a spec being typed now; a committed one keeps it until it is changed.
  // (Each test's scope tag is read from the test list: scripts/gate/specs.mjs.)
  const typing = uncommitted("tests");
  for (const layer of ["api", "ui", "e2e"]) {
    for (const spec of files[layer]) {
      const content = read(spec);
      if ((!typing || typing.changed.has(spec)) && LAYER_TAGS.some((tag) => tagsOf(content).has(tag))) {
        report.warn(spec, "a layer tag (@api / @ui / @e2e) is no longer needed — the folder tests/<layer>/ says the layer; a tag says only when a test runs");
      }
    }
  }

  for (const spec of files.smoke) {
    const content = read(spec);
    if (!content.includes("@smoke")) report.fail(spec, "a smoke spec tags its tests @smoke");
    if (content.includes("@regression")) report.fail(spec, "a smoke spec carries only @smoke — regression lives in the feature folders");
  }
}

function checkSmokeGroups(files, report) {
  // Smoke is one test per feature (its tests are read from the test list: scripts/gate/specs.mjs) — never a journey,
  // never a whole group tagged at once.
  for (const spec of files.e2e) {
    if (tagsOf(read(spec)).has("@smoke")) report.fail(spec, "an E2E journey is too long for smoke — the smoke of a feature is one API or UI test of it");
  }
  for (const spec of [...files.api, ...files.ui]) {
    if (/\.describe\([^)]*tag\s*:[^)]*@smoke/.test(read(spec))) report.fail(spec, "tags a whole group @smoke — a feature's smoke is one test, tagged on its own");
  }
}

/**
 * What each `Setup:` step of a spec does, one line each: its callback's body — `() => <call>` or
 * `async () => { await <call>; … }` (fixtures destructured or not), comments left out — none for a
 * step holding another step.
 */
function setupBodies(source) {
  const bodies = [];
  for (const match of source.matchAll(/\btest\.step\(\s*(["'`])Setup:(?:(?!\1)[^\\]|\\.)*\1\s*,\s*/g)) {
    const end = closeOf(source, match.index + "test.step".length);
    if (end === -1) continue;
    const callback = source.slice(match.index + match[0].length, end);
    const arrow = /^(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>\s*/.exec(callback);
    if (!arrow) continue;
    let body = callback.slice(arrow[0].length).replace(/[\s,]+$/, "");
    if (body.startsWith("{")) {
      if (closeOf(body, 0) !== body.length - 1) continue;
      body = body.slice(1, -1);
    }
    const statements = statementsOf(body)
      .map(({ text }) => text)
      .filter((text) => !/^(\/\/|\/\*|\*)/.test(text))
      .map((text) => text.replace(/^(?:return\s+)?(?:await\s+)?/, "").replace(/;$/, "").replace(/\s+/g, " ").trim());
    if (statements.length && !statements.some((text) => text.includes("test.step("))) bodies.push(statements.join("; "));
  }
  return bodies;
}

function checkRepeatedSetup(files, report) {
  // What several tests stand on is a fixture of the app: the same `Setup:` step — the same call — in
  // two tests of an app, in one spec or in several, is a repeat (agents/rules/code.md).
  const byApp = new Map();
  for (const spec of [...files.api, ...files.ui, ...files.e2e]) {
    const app = path.relative(at("tests"), spec).split(path.sep)[1];
    for (const call of setupBodies(read(spec))) {
      const calls = byApp.get(app) ?? new Map();
      calls.set(call, [...(calls.get(call) ?? []), spec]);
      byApp.set(app, calls);
    }
  }
  for (const calls of byApp.values()) {
    for (const [call, specs] of [...calls].filter(([, specs]) => specs.length > 1)) {
      const where = [...new Set(specs.map((spec) => path.basename(spec)))].join(", ");
      for (const spec of new Set(specs)) {
        report.fail(spec, `"${call.slice(0, 90)}" is the Setup of ${specs.length} tests (${where}) — what tests stand on is a fixture of the app (src/fixtures/<app>/data.fixture.ts, or pages.fixture.ts when it is made through a Page Object), taken as a parameter (agents/rules/code.md)`);
      }
    }
  }
}

function checkQuarantineReasons(files, report) {
  // A quarantined test says why, so it can be healed and released (docs/test-strategy.md §8a).
  for (const spec of files.specs) {
    const content = read(spec);
    for (const tag of ["flaky", "wip"]) {
      if (content.includes(`@${tag}`) && !new RegExp(`//\\s*${tag}\\s*:\\s*\\S`).test(content)) {
        report.fail(spec, `@${tag} without its reason — add \`// ${tag}: <cause> — <ticket or plan note>\` above the test`);
      }
    }
  }
}

function checkLocks(files, report) {
  // Tests that share a state on the account declare the same lock (Playwright never runs them at
  // once); the map names each lock, so two specs never spell one state two ways.
  const allowed = new Set(registered("Shared state (test locks)"));
  for (const spec of files.specs) {
    for (const lock of locksOf(read(spec))) {
      if (!KEBAB.test(lock)) report.fail(spec, `lock "${lock}" — a lock is named after the state it protects, in kebab-case`);
      else if (!allowed.has(lock)) report.fail(spec, `lock "${lock}" is not registered — add it to specs/project-map.md §Shared state (test locks) with the state it protects`);
    }
  }
}

function checkHooksAndRunMode(files, report) {
  for (const spec of files.specs) {
    const content = read(spec);
    const sharedHooks = /test\.(beforeAll|afterAll)\s*\(/.test(content);
    const serial = /describe\.configure\(\s*\{[^}]*mode\s*:\s*["'`]serial["'`]/.test(content);
    // Serial skips the rest of the file after one failure — only shared setup (beforeAll/afterAll) needs it.
    if (sharedHooks && !serial) report.fail(spec, 'beforeAll/afterAll share state between tests — add test.describe.configure({ mode: "serial" })');
    if (serial && !sharedHooks) report.fail(spec, 'mode: "serial" without beforeAll/afterAll — the tests are independent, drop it');
    if (/describe\.configure\(\s*\{[^}]*mode\s*:\s*["'`]default["'`]/.test(content)) {
      report.fail(spec, 'mode: "default" runs the whole file in one worker — tests that share a state declare the same lock instead (specs/project-map.md §Shared state)');
    }

    const loginFeature = /\/(login|auth|sign-in)(\/|$)/.test(rel(spec));
    if (!loginFeature && /test\.beforeEach[\s\S]*?\.login\s*\(/.test(content)) {
      report.fail(spec, "signs in through the UI in beforeEach — tests start signed in through the role option (test.use({ role }))");
    }
  }
}

function checkUiSpecs(files, report) {
  for (const spec of [...files.ui, ...files.e2e]) {
    const content = read(spec);
    if (content.includes("toHaveScreenshot(") && !content.includes("@visual")) {
      report.fail(spec, "compares screenshots without the @visual tag — register @visual in specs/project-map.md §Allowed tags first");
    }
    // The same page opened the same way by two tests of a file is opened once, in a test.beforeEach of
    // their describe. A test's opening is its first `<x>Page.open…(…)` call before its first check;
    // navigating later in the test, opening a dialog again, or an opening handed to answerTo /
    // answersTo (its answer is the case's truth, which a beforeEach cannot give the test) is the
    // test's own action.
    const lines = content.split(/\r?\n/);
    const openings = new Map();
    for (const { title, line } of testsOf(content)) {
      const after = lines.slice(line + 1);
      const end = after.findIndex((text) => /^\s*test(\.describe|\.beforeEach|\.afterEach|\.beforeAll|\.afterAll)?\(/.test(text));
      const body = (end === -1 ? after : after.slice(0, end)).join("\n");
      const firstCheck = body.search(/\bexpect\w*\(/);
      const opening = openingCallIn(firstCheck === -1 ? body : body.slice(0, firstCheck));
      if (opening) openings.set(opening, [...(openings.get(opening) ?? []), title]);
    }
    for (const [opening, titles] of [...openings].filter(([, titles]) => titles.length > 1)) {
      report.fail(spec, `"${opening}" opens ${titles.length} tests (${titles.map((title) => `"${title}"`).join(", ")}) — open it once in a test.beforeEach of their describe (agents/rules/code.md "No repeats")`);
    }
  }
}

/**
 * The first `<x>Page.open…(…)` call in the text, arguments and all (`ordersPage.openInShop(id, lastMonths(3))`)
 * — none when that call is inside an `answerTo(` / `answersTo(` call: the test takes its answer.
 */
function openingCallIn(text) {
  const match = /\b[\w$]+Page\.open\w*\(/.exec(text);
  if (!match) return undefined;
  const before = text.slice(0, match.index);
  const listener = [...before.matchAll(/\banswers?To\(/g)].pop();
  if (listener) {
    const between = before.slice(listener.index);
    if ((between.match(/\(/g) ?? []).length > (between.match(/\)/g) ?? []).length) return undefined;
  }
  let depth = 0;
  for (let index = match.index + match[0].length - 1; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    if (text[index] === ")") depth -= 1;
    if (depth === 0) return text.slice(match.index, index + 1).replace(/\s+/g, " ");
  }
  return undefined;
}

function checkMocks(files, report) {
  // A mocked response tests how the UI shows a state, not the product — the reader of the spec must see it.
  for (const file of [...files.uiModels, ...files.clients]) {
    if (/\.route\s*\(/.test(read(file))) report.fail(file, 'mocks a server response out of the spec\'s sight — move page.route into the spec with a "// mocked: <why>" comment');
  }
  for (const spec of files.specs) {
    const content = read(spec);
    if (/\.route\s*\(/.test(content) && !/\/\/\s*mocked\s*:\s*\S/.test(content)) {
      report.fail(spec, 'mocks a server response without saying why — add "// mocked: <why the real state is unreachable>" above it');
    }
  }
}

function checkCaseLinks(files, report) {
  // A test written from a manual case links it — `tms(101)` from its app's `caseLinks`, which builds
  // the URL from the map (specs/project-map.md §Test cases (TMS)); a URL spelled in the spec still
  // works, but repeats the map in every spec.
  const caseAnnotation = /type:\s*["'`]tms["'`]\s*,\s*description:\s*["'`]([^"'`]*)["'`]/g;
  for (const spec of [...files.ui, ...files.api, ...files.e2e]) {
    const content = read(spec);
    const links = [...content.matchAll(caseAnnotation)].map((m) => m[1]);
    const helper = /\bcaseLinks\(/.test(content) && /\btms\(\s*["'`]?[\w-]+/.test(content);
    if (links.length) {
      report.warn(spec, `spells ${links.length} case URL(s) — take "const tms = caseLinks(<folder>)" from the app's test.ts and link each test with tms(<case id>)`);
    }
    // A value built in code (`${CASE_FOLDER}/tc/${id}`) is checked by the run, not here.
    for (const link of links.filter((value) => !/^https?:\/\//.test(value) && !value.includes("${"))) {
      report.fail(spec, `TMS link "${link}" is not a URL — use the case's full URL (template in specs/project-map.md §Test cases (TMS))`);
    }
    // A test from a TMS case is named after it — `TC-101 · <the case's title>`, a scenario
    // `TC-101 · S2 · <what it proves>` — so the report, the code and the TMS read the same. A name
    // differing only by "(API)" / "(UI)" reads as one test run twice.
    if (links.length || helper || /type:\s*["'`]tms["'`]/.test(content)) {
      const titles = testsOf(content).map(({ title }) => title);
      for (const title of titles.filter((value) => !new RegExp(`^${CASE_PREFIX}\\d+ · `).test(value))) {
        report.warn(spec, `"${title}" links a TMS case but is not named after it — "<case id> · <the case's title>", a scenario "<case id> · S<n> · <what it proves>" (the implement skill, Naming)`);
      }
      for (const title of titles.filter((value) => /\((?:API|UI|E2E)\)\s*$/i.test(value))) {
        report.warn(spec, `"${title}" names the layer — one scenario has one test; a case of several obligations is split into scenarios "<case id> · S<n> · <what it proves>" (the implement skill, Naming)`);
      }
      // A scenario's name and the old part after " — " are read on one line in the report.
      for (const title of titles) {
        const tailOf = /^[^·]+·\s*S\d+\s*·\s*(.+)$/.exec(title)?.[1] ?? / — (.+)$/.exec(title)?.[1];
        const words = tailOf?.split(/\s+/).length ?? 0;
        if (words > 10) report.warn(spec, `"${title}" — ${words} words in the scenario's name; name what it proves in a few (≤ 8) (the implement skill, Naming)`);
      }
    }
    // tests/<layer>/<platform>/<area>/<feature>/<file> → specs/<platform>/<area>/<feature>/<feature>.md
    const parts = path.relative(at("tests"), spec).split(path.sep);
    const plan = parts.length === 5 ? at("specs", parts[1], parts[2], parts[3], `${parts[3]}.md`) : undefined;
    if (links.length === 0 && !helper && plan && fs.existsSync(plan) && new RegExp(`^- .*TMS:\\s*(?:${CASE_PREFIX})?\\d`, "m").test(read(plan))) {
      report.warn(spec, "the plan is built from TMS cases, but the tests do not link them — const tms = caseLinks(<folder>) from the app's test.ts, then annotation: tms(<case id>) on each test");
    }
  }
}

function checkSessionEndings(files, report) {
  // Signing out, changing the password or ending sessions on the shared session signs out every test
  // running alongside — such a test works on a session of its own. An action, not a mention: a
  // click on such a control or a Page Object method that does it.
  const action = [
    /\.(signOut|signout|logOut|logout|changePassword|endAllSessions|endSessions|endOtherSessions)\s*\(/,
    /getBy\w+\([^)]*(sign\s*-?\s*out|log\s*-?\s*out|change password|end all sessions)[^)]*\)[^;\n]*\.click\(/i,
  ];
  const ownSession = /session\s*:\s*["'`](own|signed-out)["'`]/;
  for (const spec of [...files.ui, ...files.e2e]) {
    const content = read(spec);
    if (action.some((pattern) => pattern.test(content)) && !ownSession.test(content)) {
      report.fail(spec, 'ends its session (signs out, changes the password, ends sessions) on the shared one — every test running alongside would be signed out too. test.use({ session: "own" }) gives it a session of its own (or "signed-out", then signIn())');
    }
  }
}

/**
 * specs/known-bugs.md names tests that exist, in their layer, each with its ticket and the step it fails
 * at — a row nobody's test matches would mark nothing, and a test would stay red for a filed bug. The Ticket is an id,
 * `not filed` or `question: <what, of whom>`; rows under `## Closed` are the history and name no live test.
 */
function checkKnownBugs(files, report) {
  const registry = at("specs", "known-bugs.md");
  if (!fs.existsSync(registry)) return;
  const rows = read(registry)
    .split(/^## Closed\b/m)[0]
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().replace(/^`|`$/g, "")))
    .filter(([test]) => test && test !== "Test" && !/^-+$/.test(test));
  for (const [test, layer = "", ticket, step] of rows) {
    const specs = files[layer.toLowerCase()] ?? [];
    const named = specs.some((spec) => read(spec).includes(`"${test}"`) || read(spec).includes(`"${test} · `));
    if (!["api", "ui", "e2e"].includes(layer.toLowerCase())) report.fail(registry, `"${test}" — Layer is API, UI or E2E, not "${layer}"`);
    else if (!named) report.fail(registry, `"${test}" — no ${layer} test is titled so (or starts with it as its case id): fix the row, or remove it`);
    if (!ticket || !step) report.fail(registry, `"${test}" — a row names its Ticket and the step it Fails at`);
    else if (/^question\b/i.test(ticket) && !/^question:\s*\S/i.test(ticket)) report.fail(registry, `"${test}" — a question's Ticket says what was asked, of whom: "question: <what, of whom>"`);
  }
}

/**
 * A test still a skeleton: what `npm run spec:draft` writes for the agent to replace — a step's
 * `// Route: …` and `// expect: …` comments — or a template placeholder `<…>` left in a test or step
 * title (spec:draft's "… and verify <…>" too).
 */
function checkDraftLeftovers(files, report) {
  const comments = /^[ \t]*\/\/[ \t]*(Route(?: \(step [^)]*\))?|expect):/gm;
  const placeholder = /<[^\s<>][^<>]*>/;
  const stepTitles = (text) => [...text.matchAll(/\btest\.step\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((match) => match[2]);
  for (const spec of files.specs) {
    const content = read(spec).replace(/\r\n/g, "\n");
    const tests = testsOf(content);
    // The text before the first test too: a comment there is a skeleton's as well.
    const head = tests.length ? content.split("\n").slice(0, tests[0].line).join("\n") : content;
    for (const { title, body } of [{ title: null, body: head }, ...tests]) {
      const found = [...body.matchAll(comments)].map((match) => (match[1] === "expect" ? "expect" : "Route"));
      const unwritten = ["Route", "expect"].map((kind) => [kind, found.filter((each) => each === kind).length]).filter(([, count]) => count).map(([kind, count]) => `${count} // ${kind}: comment(s)`);
      const unnamed = [...(title && placeholder.test(title) ? ["a <…> in its title"] : []), ...stepTitles(body).filter((step) => placeholder.test(step)).map((step) => `a <…> in step "${step}"`)];
      if (!unwritten.length && !unnamed.length) continue;
      const todo = [
        ...(unwritten.length ? ["write each step's code where its comments say, then delete them (npm run spec:draft's skeleton — the implement skill, Shared start)"] : []),
        ...(unnamed.length ? ["name what the test or step does or verifies (the implement skill, Naming)"] : []),
      ];
      report.fail(spec, `${title ? `"${title}"` : "the code before its first test"} is still a skeleton — ${[...unwritten, ...unnamed].join(", ")}: ${todo.join("; ")}`);
    }
  }
}

export const packSpecRules = [checkTags, checkSmokeGroups, checkRepeatedSetup, checkLocks, checkQuarantineReasons, checkHooksAndRunMode, checkUiSpecs, checkMocks, checkCaseLinks, checkSessionEndings, checkKnownBugs, checkDraftLeftovers];
