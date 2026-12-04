import fs from "node:fs";
import path from "node:path";
import { core } from "../core.mjs";
import { collectRulesOf, collectsName } from "../reader.mjs";
import { bodyOf, callsNamed, factsOf, gateOf, linesOf, runTestsOf, textsIn, titleOf } from "./facts.mjs";

const { at, read, rel, uncommitted } = await core("gate/context.mjs");
const { CASE_PREFIX } = await core("gate/plans.mjs");
const { KEBAB, LAYER_TAGS, registered, registeredTags } = await core("gate/specs.mjs");

/**
 * What a spec's source declares beyond its tests' list entries (scripts/gate/specs.mjs reads those): a tag anywhere in
 * the file, its quarantine reasons, hooks, mocks and case links, locks, a Setup repeated — and no skeleton left. The
 * TypeScript pack's rules (scripts/pack/ts/gate/specs.mjs) read on the facts of `@test`, `@describe`, `@use`,
 * `describe_tags`, fixtures and `with step(…)`.
 */

const TEST_CALLS = ["test", "test.skip", "test.fixme"];

/** Every tag a spec writes: `tag=` of @test / @describe, describe_tags(…) — lower-case, as the test list reads them. */
function tagsOf(spec) {
  const calls = gateOf(spec).calls;
  const written = [
    ...calls.filter((call) => [...TEST_CALLS, "describe"].includes(call.name)).flatMap((call) => textsIn(call.kwargs.tag)),
    ...calls.filter((call) => call.attr === "describe_tags").flatMap((call) => textsIn(call.first)),
  ];
  // describe_tags("@a", "@b"): every argument — the reader keeps the first; the code text gives the rest.
  for (const match of gateOf(spec).code.matchAll(/\bdescribe_tags\(([^)]*)\)/g)) written.push(...[...match[1].matchAll(/["'](@[^"']+)["']/g)].map((each) => each[1]));
  return new Set(written.filter((tag) => tag.startsWith("@")).map((tag) => tag.toLowerCase()));
}

/** Locks a spec declares: `lock=` on a test or a describe. */
const locksOf = (spec) => callsNamed(spec, [...TEST_CALLS, "describe"]).flatMap((call) => textsIn(call.kwargs.lock));

function checkTags(files, report) {
  const allowed = registeredTags();
  for (const spec of files.specs) {
    for (const tag of tagsOf(spec)) {
      if (!allowed.has(tag)) report.fail(spec, `tag ${tag} is not registered — add it to specs/project-map.md §Allowed tags with its "apply when" first`);
    }
  }

  // The layer tag is advice for a spec being typed now; a committed one keeps it until it is changed.
  const typing = uncommitted("tests");
  for (const layer of ["api", "ui", "e2e"]) {
    for (const spec of files[layer]) {
      if ((!typing || typing.changed.has(spec)) && LAYER_TAGS.some((tag) => tagsOf(spec).has(tag))) {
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
  for (const spec of files.e2e) {
    if (tagsOf(spec).has("@smoke")) report.fail(spec, "an E2E journey is too long for smoke — the smoke of a feature is one API or UI test of it");
  }
  for (const spec of [...files.api, ...files.ui]) {
    const describes = [...callsNamed(spec, ["describe"]).flatMap((call) => textsIn(call.kwargs.tag)), ...[...gateOf(spec).code.matchAll(/\bdescribe_tags\(([^)]*)\)/g)].map((match) => match[1])];
    if (describes.some((tag) => /@smoke\b/i.test(tag))) report.fail(spec, "tags a whole group @smoke — a feature's smoke is one test, tagged on its own");
  }
}

/** What each `with step("Setup: …"):` of a spec does, one line each: its body's statements — none for a step holding another step. */
function setupBodies(spec) {
  const statements = gateOf(spec).statements.filter(({ kind }) => kind !== "decorator");
  const bodies = [];
  for (const step of statements.filter(({ kind, text }) => /^(?:Async)?With$/.test(kind) && /(?<![.\w])step\(\s*[fFrRuU]{0,2}(["'])Setup:/.test(text))) {
    const inside = statements.filter(({ line, depth }) => line > step.line && line <= step.endLine && depth === step.depth + 1);
    const texts = inside.map(({ text }) => text.replace(/^return\s+/, "").replace(/\s+/g, " ").trim());
    const nested = statements.some(({ line, kind, text }) => line > step.line && line <= step.endLine && /With$/.test(kind) && /(?<![.\w])step\(/.test(text));
    if (texts.length && !nested) bodies.push(texts.join("; "));
  }
  return bodies;
}

function checkRepeatedSetup(files, report) {
  // What several tests stand on is a fixture of the app: the same `Setup:` step — the same call — in two tests of an
  // app, in one spec or in several, is a repeat (agents/rules/code.md).
  const byApp = new Map();
  for (const spec of [...files.api, ...files.ui, ...files.e2e]) {
    const app = path.relative(at("tests"), spec).split(path.sep)[1];
    for (const call of setupBodies(spec)) {
      const calls = byApp.get(app) ?? new Map();
      calls.set(call, [...(calls.get(call) ?? []), spec]);
      byApp.set(app, calls);
    }
  }
  for (const calls of byApp.values()) {
    for (const [call, specs] of [...calls].filter(([, specs]) => specs.length > 1)) {
      const where = [...new Set(specs.map((spec) => path.basename(spec)))].join(", ");
      for (const spec of new Set(specs)) {
        report.fail(spec, `"${call.slice(0, 90)}" is the Setup of ${specs.length} tests (${where}) — what tests stand on is a fixture of the app (src/fixtures/<app>/data.py, or pages.py when it is made through a Page Object), taken as a parameter (agents/rules/code.md)`);
      }
    }
  }
}

function checkQuarantineReasons(files, report) {
  // A quarantined test says why, so it can be healed and released (docs/test-strategy.md §8a).
  for (const spec of files.specs) {
    const content = read(spec);
    const comments = factsOf(spec).comments.map(({ text }) => text);
    for (const tag of ["flaky", "wip"]) {
      if (content.includes(`@${tag}`) && !comments.some((text) => new RegExp(`^${tag}\\s*:\\s*\\S`).test(text))) {
        report.fail(spec, `@${tag} without its reason — add \`# ${tag}: <cause> — <ticket or plan note>\` above the test`);
      }
    }
  }
}

function checkLocks(files, report) {
  // Tests that share a state on the account declare the same lock (they never run at once); the map names each lock,
  // so two specs never spell one state two ways.
  const allowed = new Set(registered("Shared state (test locks)"));
  for (const spec of files.specs) {
    for (const lock of locksOf(spec)) {
      if (!KEBAB.test(lock)) report.fail(spec, `lock "${lock}" — a lock is named after the state it protects, in kebab-case`);
      else if (!allowed.has(lock)) report.fail(spec, `lock "${lock}" is not registered — add it to specs/project-map.md §Shared state (test locks) with the state it protects`);
    }
  }
}

/** The fixtures and xunit hooks a spec defines that run once for several tests (≈ beforeAll / afterAll). */
const sharedHooksOf = (spec) =>
  gateOf(spec).functions.filter(
    ({ name, fixture }) => /^(setup|teardown)_(class|module)$|^(setUpClass|tearDownClass|setUpModule|tearDownModule)$/.test(name) || (fixture && ["class", "module", "package", "session"].includes(fixture.scope)),
  );

function checkHooksAndRunMode(files, report) {
  for (const spec of files.specs) {
    const modes = callsNamed(spec, ["describe"]).map((call) => call.kwargs.mode?.value);
    const sharedHooks = sharedHooksOf(spec).length > 0;
    const serial = modes.includes("serial");
    // Serial skips the rest of the class after one failure — only shared setup (a class or module fixture) needs it.
    if (sharedHooks && !serial) report.fail(spec, 'a class or module fixture shares state between tests — add mode="serial" to @describe(…)');
    if (serial && !sharedHooks) report.fail(spec, 'mode="serial" without a class or module fixture — the tests are independent, drop it');
    if (modes.includes("default")) {
      report.fail(spec, 'mode="default" runs the whole file in one worker — tests that share a state declare the same lock instead (specs/project-map.md §Shared state)');
    }

    const loginFeature = /\/(login|auth|sign-in)(\/|$)/.test(rel(spec));
    const signsIn = gateOf(spec).functions.some(({ fixture, calls }) => fixture?.autouse && fixture.scope === "function" && calls.includes("login"));
    if (!loginFeature && signsIn) report.fail(spec, "signs in through the UI in an autouse fixture — tests start signed in through the role option (@use(role=…))");
  }
}

/**
 * The first `<x>_page.open…(…)` call in a test's code before its first check, arguments and all — none when that call
 * is inside an `answer_to(` / `answers_to(` call: the test takes its answer.
 */
function openingCallIn(text) {
  const match = /\b\w+_page\.open\w*\(/.exec(text);
  if (!match) return undefined;
  const before = text.slice(0, match.index);
  const listener = [...before.matchAll(/\banswers?_to(?:_on\([^()]*\))?\(/g)].pop();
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

function checkUiSpecs(files, report) {
  for (const spec of [...files.ui, ...files.e2e]) {
    if (/\bexpect_screenshot\s*\(/.test(gateOf(spec).bare) && !read(spec).includes("@visual")) {
      report.fail(spec, "compares screenshots without the @visual tag — register @visual in specs/project-map.md §Allowed tags first");
    }
    // The same page opened the same way by two tests of a class is opened once, in an autouse fixture of their class.
    // A test's opening is its first `<x>_page.open…(…)` call before its first check; navigating later in the test or an
    // opening handed to answer_to / answers_to (its answer is the case's truth) is the test's own action.
    const openings = new Map();
    for (const test of runTestsOf(spec)) {
      const { text, offsetOf } = bodyOf(spec, test);
      const firstCheck = test.checks[0];
      const opening = openingCallIn(firstCheck ? text.slice(0, offsetOf(firstCheck.line)) : text);
      if (opening) openings.set(opening, [...(openings.get(opening) ?? []), titleOf(test)]);
    }
    for (const [opening, titles] of [...openings].filter(([, titles]) => titles.length > 1)) {
      report.fail(spec, `"${opening}" opens ${titles.length} tests (${titles.map((title) => `"${title}"`).join(", ")}) — open it once in an autouse fixture of their class (agents/rules/code.md "No repeats")`);
    }
  }
}

function checkMocks(files, report) {
  // A mocked response tests how the UI shows a state, not the product — the reader of the spec must see it.
  for (const file of [...files.uiModels, ...files.clients]) {
    if (/\.route\s*\(/.test(gateOf(file).bare)) report.fail(file, 'mocks a server response out of the spec\'s sight — move page.route into the spec with a "# mocked: <why>" comment');
  }
  for (const spec of files.specs) {
    if (/\.route\s*\(/.test(gateOf(spec).bare) && !factsOf(spec).comments.some(({ text }) => /^mocked\s*:\s*\S/.test(text))) {
      report.fail(spec, 'mocks a server response without saying why — add "# mocked: <why the real state is unreachable>" above it');
    }
  }
}

function checkCaseLinks(files, report) {
  // A test written from a manual case links it — `tms(101)` from its app's `case_links`, which builds the URL from the
  // map (specs/project-map.md §Test cases (TMS)); a URL spelled in the spec (`case_url("…")`) still works, but repeats
  // the map in every spec.
  for (const spec of [...files.ui, ...files.api, ...files.e2e]) {
    const calls = gateOf(spec).calls;
    const spelled = calls.filter((call) => call.attr === "case_url");
    const links = spelled.filter((call) => typeof call.first?.value === "string" && !call.first.dynamic).map((call) => call.first.value);
    const helper = calls.some((call) => call.attr === "case_links") && calls.some((call) => call.name === "tms" && call.first && call.first.value !== undefined);
    if (links.length) {
      report.warn(spec, `spells ${links.length} case URL(s) — take "tms = case_links(<folder>)" from the app's test.py and link each test with tms(<case id>)`);
    }
    for (const link of links.filter((value) => !/^https?:\/\//.test(value))) {
      report.fail(spec, `TMS link "${link}" is not a URL — use the case's full URL (template in specs/project-map.md §Test cases (TMS))`);
    }
    // A test from a TMS case is named after it — `TC-101 · <the case's title>`, a scenario `TC-101 · S2 · <what it
    // proves>` — so the report, the code and the TMS read the same.
    if (links.length || helper || spelled.length || calls.some((call) => call.name === "tms")) {
      const titles = runTestsOf(spec).map(titleOf);
      for (const title of titles.filter((value) => !new RegExp(`^${CASE_PREFIX}\\d+ · `).test(value))) {
        report.warn(spec, `"${title}" links a TMS case but is not named after it — "<case id> · <the case's title>", a scenario "<case id> · S<n> · <what it proves>" (the implement skill, Naming)`);
      }
      for (const title of titles.filter((value) => /\((?:API|UI|E2E)\)\s*$/i.test(value))) {
        report.warn(spec, `"${title}" names the layer — one scenario has one test; a case of several obligations is split into scenarios "<case id> · S<n> · <what it proves>" (the implement skill, Naming)`);
      }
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
      report.warn(spec, "the plan is built from TMS cases, but the tests do not link them — tms = case_links(<folder>) from the app's test.py, then annotation=tms(<case id>) on each test");
    }
  }
}

function checkSessionEndings(files, report) {
  // Signing out, changing the password or ending sessions on the shared session signs out every test running alongside
  // — such a test works on a session of its own. An action, not a mention: a click on such a control or a Page Object
  // method that does it.
  const action = [
    /\.(sign_out|signout|log_out|logout|change_password|end_all_sessions|end_sessions|end_other_sessions)\s*\(/,
    /get_by_\w+\([^)]*(sign\s*-?\s*out|log\s*-?\s*out|change password|end all sessions)[^)]*\)[^\n]*\.click\(/i,
  ];
  const ownSession = /\bsession\s*=\s*["'](own|signed-out)["']/;
  for (const spec of [...files.ui, ...files.e2e]) {
    const content = gateOf(spec).code;
    if (action.some((pattern) => pattern.test(content)) && !ownSession.test(content)) {
      report.fail(spec, 'ends its session (signs out, changes the password, ends sessions) on the shared one — every test running alongside would be signed out too. @use(session="own") gives it a session of its own (or "signed-out", then sign_in())');
    }
  }
}

/**
 * specs/known-bugs.md names tests that exist, in their layer, each with its ticket and the step it fails at — a row
 * nobody's test matches would mark nothing, and a test would stay red for a filed bug. The Ticket is an id, `not filed`
 * or `question: <what, of whom>`; rows under `## Closed` are the history and name no live test.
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
    const named = specs.some((spec) => factsOf(spec).tests.map(titleOf).some((title) => title === test || title.startsWith(`${test} · `)));
    if (!["api", "ui", "e2e"].includes(layer.toLowerCase())) report.fail(registry, `"${test}" — Layer is API, UI or E2E, not "${layer}"`);
    else if (!named) report.fail(registry, `"${test}" — no ${layer} test is titled so (or starts with it as its case id): fix the row, or remove it`);
    if (!ticket || !step) report.fail(registry, `"${test}" — a row names its Ticket and the step it Fails at`);
    else if (/^question\b/i.test(ticket) && !/^question:\s*\S/i.test(ticket)) report.fail(registry, `"${test}" — a question's Ticket says what was asked, of whom: "question: <what, of whom>"`);
  }
}

/**
 * A test still a skeleton: what `npm run spec:draft` writes for the agent to replace — a step's `# Route: …` and
 * `# expect: …` comments — or a template placeholder `<…>` left in a test or step title.
 */
function checkDraftLeftovers(files, report) {
  const comment = /^(Route(?: \(step [^)]*\))?|expect):/;
  const placeholder = /<[^\s<>][^<>]*>/;
  for (const spec of files.specs) {
    const facts = factsOf(spec);
    const lines = linesOf(read(spec).replace(/\r\n?/g, "\n"));
    const own = facts.comments.filter(({ line, text }) => comment.test(text) && /^\s*#/.test(lines[line] ?? ""));
    const tests = facts.tests;
    // The text before the first test too: a comment there is a skeleton's as well.
    const parts = [{ title: null, from: 0, to: (tests[0]?.line ?? Infinity) - 1, steps: [] }, ...tests.map((test) => ({ title: titleOf(test), from: test.line, to: test.endLine, steps: test.steps }))];
    for (const { title, from, to, steps } of parts) {
      const found = own.filter(({ line }) => line >= from && line <= to).map(({ text }) => (comment.exec(text)[1] === "expect" ? "expect" : "Route"));
      const unwritten = ["Route", "expect"].map((kind) => [kind, found.filter((each) => each === kind).length]).filter(([, count]) => count).map(([kind, count]) => `${count} # ${kind}: comment(s)`);
      const unnamed = [...(title && placeholder.test(title) ? ["a <…> in its title"] : []), ...steps.filter((step) => placeholder.test(step.title)).map((step) => `a <…> in step "${step.title}"`)];
      if (!unwritten.length && !unnamed.length) continue;
      const todo = [
        ...(unwritten.length ? ["write each step's code where its comments say, then delete them (npm run spec:draft's skeleton — the implement skill, Shared start)"] : []),
        ...(unnamed.length ? ["name what the test or step does or verifies (the implement skill, Naming)"] : []),
      ];
      report.fail(spec, `${title ? `"${title}"` : "the code before its first test"} is still a skeleton — ${[...unwritten, ...unnamed].join(", ")}: ${todo.join("; ")}`);
    }
  }
}

/**
 * An @test pytest never collects: its function's name is off pyproject's python_functions, or a class around it off
 * python_classes — pytest skips it without a word, so the test list and the run never see it.
 */
function checkCollected(files, report) {
  const rules = collectRulesOf(at());
  const renamed = (name, options, upper) => `${options[0].replace(/[*?[].*$/, "")}${upper ? name[0].toUpperCase() + name.slice(1) : name}`;
  for (const spec of files.specs) {
    const classes = new Map();
    for (const test of factsOf(spec).tests.filter((each) => each.collected === false && each.decorators.some(({ name }) => TEST_CALLS.includes(name ?? "")))) {
      if (!collectsName(test.name, rules.functions)) {
        report.fail(spec, `@test on ${test.name} (line ${test.defLine}) — pytest never collects it, its name is off python_functions (${rules.functions.join(" ")}): rename it ${renamed(test.name, rules.functions, false)}`);
      }
      for (const scope of test.scopes.filter(({ name }) => !collectsName(name, rules.classes))) classes.set(`${scope.name}:${scope.line}`, scope);
    }
    for (const scope of classes.values()) {
      report.fail(spec, `class ${scope.name} (line ${scope.line}) holds @test functions pytest never collects, its name is off python_classes (${rules.classes.join(" ")}): rename it ${renamed(scope.name, rules.classes, true)}`);
    }
  }
}

export const packSpecRules = [checkTags, checkSmokeGroups, checkRepeatedSetup, checkLocks, checkQuarantineReasons, checkHooksAndRunMode, checkUiSpecs, checkMocks, checkCaseLinks, checkSessionEndings, checkKnownBugs, checkDraftLeftovers, checkCollected];
