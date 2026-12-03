import { bodyOf, runTestsOf } from "./facts.mjs";

/**
 * A routed test proven as its routes say (docs/Layer Routing Algorithm.md), read in its body: core matches each listed
 * test to its routed ready scenario and judges its owner (scripts/gate/routes.mjs, ctx.routedTests()); this reads what
 * the test does against the routes — the action's answer (and what it sent) through answer_to / answers_to, no second
 * read of it, nothing listened to when the browser decides alone, a screen check of each kind in each routed step; an
 * API test calls its stand-data rule. What is being written fails; what was written before routing is warned. The
 * TypeScript pack's rule (scripts/pack/ts/gate/routes.mjs) on a Python test's body.
 */

const why = "docs/Layer Routing Algorithm.md";

const isPrepOrCleanup = (title) => /^(Setup|Cleanup):/.test(title ?? "");
const snake = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
// A named check stands for the matcher it holds: an app's rule the step asserts (assert rows_not_adding_up(…) == [],
// assert out_of_order(…) == "none") or an older assertion helper (expect_toast, expect_rows_add_up); the HTTP and
// stand-data helpers and the readers of an answer or a message check no screen.
const HELPER = /\bexpect_(?!(?:json|status|answer|stand_data|screenshot)\()[a-z]\w*\(|\bassert\s+(?:not\s+)?(?!(?:toast_with|answer_of|shown_\w*|len|isinstance|all|any)\()[a-z_]\w*\(/;
// A client's read: the older expect_json, or answer_of on a call (answer_of(orders.get(id))) — never on the page's
// answer when_answered returned (answer_of(answer)).
const READS = /\bexpect_json\(|\banswer_of\(\s*\w+\.\w+\(/g;
// The checks of each kind on screen; a named check counts for any kind.
const KIND_PROOF = {
  value: /\bassert\b[^\n]*(?:==|\bin\b)/g,
  // A field's value is its text too (to_have_value) — and stays a state.
  text: /\.(to_have_text|to_contain_text|to_have_values?|to_have_url)\(|\bexpect\(\s*toast_with\(/g,
  state: /\.(to_be_disabled|to_be_enabled|to_be_hidden|to_be_attached|to_be_focused|to_have_count|to_be_checked|to_be_editable|to_have_attribute|to_have_value|to_be)\(|\bassert\b[^\n]*\bis (?:not )?(?:True|False|None)\b|\bassert\s+len\(/g,
  visible: /\.to_be_visible\(/g,
};
const KIND_WORDS = {
  value: "a reader compared with shown_<block>(…) (assert reader == shown_<block>(…)) — a value the case states too: shown_<block>() — or a named check",
  text: "the exact words shown (a message, a label, a control's choice, the address) — expect(toast_with(…)).to_be_visible(), to_have_text, to_have_value (a field's text), to_have_url or a named check",
  state: "a control's state — to_be_disabled / to_be_enabled / to_be_hidden / to_have_count / to_have_attribute / assert … is True, or a named check",
  visible: "that it appeared — to_be_visible",
};

/** The steps of a test — title and where each starts in its body's text — in order. */
const stepsOf = (test, offsetOf) => test.steps.map((step) => ({ title: step.title, at: offsetOf(step.line), end: offsetOf(step.endLine + 1) }));

/** A test's text without its Setup: / Cleanup: steps — where its checks are. */
function checkText(body, steps) {
  let text = body;
  for (const step of [...steps].filter(({ title }) => isPrepOrCleanup(title)).sort((a, b) => b.at - a.at)) text = text.slice(0, step.at) + text.slice(step.at, step.end).replace(/[^\n]/g, " ") + text.slice(step.end);
  return text;
}

/** What a UI or E2E test does against its scenario's routes — the findings, in the gate's words. */
function routeFindings(body, steps, routes) {
  const findings = [];
  const stepAt = (index) => [...steps].reverse().find((step) => step.at <= index && index < step.end);
  const listens = /\banswers?_to(?:_on\([^()]*\))?\(/.test(body);
  const intercepts = routes.filter(({ kind }) => kind === "intercept");

  if (intercepts.length && !listens) {
    const first = intercepts[0];
    findings.push(`its route listens to ${first.method} ${first.path} — the action goes through answer_to(<the client's answer path>, lambda: <page>.<action>(…), has= | check= | sent= | query= | status=) — several answers of one action through answers_to — and the answer is checked there, never read again`);
  }
  if (intercepts.length) {
    if (intercepts.some(({ check }) => check) && !/\bcheck\s*=/.test(body)) findings.push(`its route proves stand data with check: ${intercepts.find(({ check }) => check).check} — hand that rule to answer_to(…, check=…)`);
    if (intercepts.some(({ sent }) => sent.length) && !/\bsent\s*=/.test(body)) findings.push(`its route checks what the page sent (sent: ${intercepts.find(({ sent }) => sent.length).sent.join(", ")}) — answer_to(…, sent={…})`);
    if (intercepts.some(({ query }) => query.length) && !/\bquery\s*=/.test(body)) findings.push(`its route checks what the page asked for (query: ${intercepts.find(({ query }) => query.length).query.join(", ")}) — answer_to(…, query={…})`);
    for (const status of new Set(intercepts.map(({ status }) => status).filter(Boolean))) {
      if (!new RegExp(`\\bstatus\\s*=\\s*${status}\\b`).test(body)) findings.push(`its route expects ${status} — answer_to(…, status=${status})`);
    }
  }
  if (routes.every(({ kind }) => kind === "no-request" || kind === "screen-only") && (listens || /\bwhen_answered\(/.test(body))) {
    findings.push(`its route is ${routes[0].kind} — the browser decides alone: nothing is listened to (no answer_to / when_answered)`);
  }

  // A client read in a check step: only the reads the routes name.
  const reads = [...body.matchAll(READS)].filter((match) => !isPrepOrCleanup(stepAt(match.index)?.title));
  const allowed = routes.filter(({ read }) => read).length;
  if (reads.length > allowed) {
    findings.push(`${reads.length} client read(s) in its checks — ${allowed ? `only the ${allowed} read(s) its routes name` : "none: the action's answer holds the data (answer_to), the screen is checked against the case's data"}; a rule's oracle comes from a fixture or the app's helper, never a spec step (${why} §9)`);
  }
  // A read in a Setup step whose result a later check uses is a check under another name; a Setup step that creates (and cleans up) is not.
  for (const step of steps.filter(({ title }) => /^Setup:/.test(title))) {
    const stepText = body.slice(step.at, step.end);
    if (!new RegExp(READS.source).test(stepText) || /\bcleanup\.(?:undo|add)\(/.test(stepText)) continue;
    const names = [...stepText.matchAll(/^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*=[^=][^\n]*(?:answer_of|expect_json)\(/gm)].flatMap((match) => match[1].split(",").map((name) => name.trim()));
    const later = body.slice(step.end).split("\n").filter((text) => /\bexpect\w*\(|\.to_[a-z]\w*\(|\bassert\b/.test(text));
    const checked = names.filter((name) => later.some((text) => new RegExp(`(^|[^\\w.])${name}\\b`).test(text)));
    if (checked.length) {
      findings.push(`step "${step.title}" reads ${checked.join(", ")} and an expectation checks it — a read whose result is expected is a check, not setup: take it from the action's answer (answer_to), or as the route's one read; a Setup step that creates data registers its cleanup (${why} §6)`);
    }
  }

  // The screen against the answer alone only for stand data (a check: route); known values are expected from the case's data.
  if (!routes.some(({ check }) => check)) {
    for (const match of body.matchAll(/^\s*(\w+)\s*=\s*answer_to\(/gm)) {
      if (new RegExp(`\\bshown_\\w*\\(\\s*${match[1]}\\s*\\)`).test(body)) findings.push(`shown_…(${match[1]}) compares the screen with the answer — expect it from the case's data (shown_…(case_data, ${match[1]}) for what only the server knows); the answer alone is shown only for stand data, a check: route (${why} §6)`);
    }
  }

  // Each routed step showing a kind has a check of that kind: one check never stands for every step.
  const checks = checkText(body, steps);
  const helpers = (checks.match(new RegExp(HELPER.source, "g")) ?? []).length;
  for (const kind of Object.keys(KIND_PROOF)) {
    const needed = new Set(routes.filter(({ screen }) => screen.some((token) => token.kind === kind)).map(({ step }) => step ?? 0)).size;
    if (!needed) continue;
    const proved = (checks.match(KIND_PROOF[kind]) ?? []).length + helpers;
    const shown = kind !== "value" || helpers > 0 || /\bshown_\w*\(/.test(checks);
    if (proved >= needed && shown) continue;
    findings.push(needed > 1 ? `its routes show a ${kind} in ${needed} steps, the test checks ${proved} — ${KIND_WORDS[kind]}, in each routed step` : `its route shows a ${kind} — ${KIND_WORDS[kind]}`);
  }
  return findings;
}

/** An API test against its routes: the stand-data rule it names (as the plan writes it, or in snake_case), a status other than 200. */
function apiRouteFindings(body, routes) {
  const findings = [];
  for (const { check, status } of routes) {
    const rule = check && /^\w+/.exec(check)[0];
    if (rule && ![rule, snake(rule)].some((name) => new RegExp(`(^|[^\\w.])${name}\\(`).test(body))) findings.push(`its route proves stand data with check: ${check} — the test calls ${rule} on the answer`);
    if (status && status !== 200 && !new RegExp(`\\b${status}\\b`).test(body)) findings.push(`its route expects ${status} — the test checks that status`);
  }
  return findings;
}

function checkRouteBodies(_files, report, ctx) {
  const tests = new Map();
  for (const { spec, owner, test, index, scenario, written } of ctx.routedTests()) {
    if (scenario.level && owner !== scenario.level) continue;
    if (!tests.has(spec)) tests.set(spec, runTestsOf(spec));
    const source = tests.get(spec)[index];
    const { text = "", offsetOf = () => 0 } = source ? bodyOf(spec, source) : {};
    const steps = source ? stepsOf(source, offsetOf) : [];
    const say = (message) => (written ? report.fail(spec, message) : report.warn(spec, message));
    const routeLines = scenario.routes.map(({ line }) => line).join(" | ");
    for (const finding of owner === "API" ? apiRouteFindings(text, scenario.routes) : routeFindings(text, steps, scenario.routes)) say(`"${test.title}" — ${finding} (${scenario.plan}: Route ${routeLines})`);
  }
}

export const packRouteRules = [checkRouteBodies];
