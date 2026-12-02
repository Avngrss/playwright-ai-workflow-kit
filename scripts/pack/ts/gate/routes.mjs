import { read } from "../../../gate/context.mjs";
import { statementsOf, testsOf } from "../reader.mjs";

/**
 * A routed test proven as its routes say (docs/Layer Routing Algorithm.md), read in its body: core matches each listed
 * test to its routed ready scenario and judges its owner (scripts/gate/routes.mjs, ctx.routedTests()); this reads what
 * the test does against the routes — the action's answer (and what it sent) through answerTo / answersTo, no second
 * read of it, nothing listened to when the browser decides alone, a screen check of each kind in each routed step; an
 * API test calls its stand-data rule. What is being written fails; what was written before routing is warned.
 */

const why = "docs/Layer Routing Algorithm.md";

/** The names a statement gives a step's result: `const x = await test.step(` / `const [a, b] = …` / `const { a, b: c } = …`. */
function namesOf(binding) {
  return binding
    .replace(/^[[{]|[\]}]$/g, "")
    .split(",")
    .map((part) => part.split(":").pop().replace(/=.*$/, "").replace(/^\.\.\./, "").trim())
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
}

/** The steps of a test's text — title and where each starts — in order. */
function stepsOf(body) {
  return [...body.matchAll(/test\.step\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((match) => ({ title: match[2], at: match.index }));
}

const isPrepOrCleanup = (title) => /^(Setup|Cleanup):/.test(title ?? "");
// A named check stands for the matcher it holds: an app's rule the step expects (expect(rowsNotAddingUp(…)),
// expect(outOfOrder(…))) or an older assertion helper (expectToast, expectRowsAddUp); the HTTP and stand-data
// helpers and the readers of an answer or a message check no screen.
const HELPER = /\bexpect(?!(?:Json|Status|Answer|StandData)\()[A-Z]\w*\(|\bexpect\(\s*(?!(?:toastWith|answerOf|shown\w*)\()[a-z]\w*\(/;
// A client's read: the older expectJson, or answerOf on a call (answerOf(orders.get(id))) — never on the
// page's answer whenAnswered returned (answerOf(answer)).
const READS = /\bexpectJson\(|\banswerOf\(\s*(?:await\s+)?[\w$]+\.[\w$]+\(/g;
// The matchers that check each kind on screen; a named check counts for any kind.
const KIND_PROOF = {
  value: /\.(toEqual|toStrictEqual|toMatchObject|toContainEqual|toContain)\(/g,
  // A field's value is its text too (toHaveValue) — and stays a state.
  text: /\.(toHaveText|toContainText|toHaveValues?|toHaveURL|toContain)\(|\bexpect\(\s*toastWith\(/g,
  state: /\.(toBeDisabled|toBeEnabled|toBeHidden|toBeAttached|toBeFocused|toHaveCount|toHaveLength|toBeChecked|toBeEditable|toHaveAttribute|toHaveValue|toBe|toBeTruthy|toBeFalsy)\(/g,
  visible: /\.toBeVisible\(/g,
};
const KIND_WORDS = {
  value: "a reader compared with shown<Block>(…) (toEqual / toMatchObject / toContainEqual) — a value the case states too: shown<Block>() — or a named check",
  text: "the exact words shown (a message, a label, a control's choice, the address) — expect(toastWith(…)).toBeVisible(), toHaveText, toHaveValue (a field's text), toHaveURL or a named check",
  state: "a control's state — toBeDisabled / toBeEnabled / toBeHidden / toHaveCount / toHaveAttribute / toBe(true), or a named check",
  visible: "that it appeared — toBeVisible",
};

/** A test's text without its Setup: / Cleanup: steps — where its checks are. */
function checkText(body, steps) {
  if (!steps.length) return body;
  return [body.slice(0, steps[0].at), ...steps.map((step, index) => (isPrepOrCleanup(step.title) ? "" : body.slice(step.at, steps[index + 1]?.at ?? body.length)))].join("\n");
}

/** What a UI or E2E test does against its scenario's routes — the findings, in the gate's words. */
function routeFindings(body, routes) {
  const findings = [];
  const steps = stepsOf(body);
  const stepAt = (index) => [...steps].reverse().find((step) => step.at <= index);
  const listens = /\banswers?To\(/.test(body);
  const intercepts = routes.filter(({ kind }) => kind === "intercept");

  if (intercepts.length && !listens) {
    const first = intercepts[0];
    findings.push(`its route listens to ${first.method} ${first.path} — the action goes through answerTo(<the client's answer path>, () => <page>.<action>(…), { has | check | sent | query | status }) — several answers of one action through answersTo — and the answer is checked there, never read again`);
  }
  if (intercepts.length) {
    if (intercepts.some(({ check }) => check) && !/\bcheck\s*:/.test(body)) findings.push(`its route proves stand data with check: ${intercepts.find(({ check }) => check).check} — hand that rule to answerTo(…, { check })`);
    if (intercepts.some(({ sent }) => sent.length) && !/\bsent\s*:/.test(body)) findings.push(`its route checks what the page sent (sent: ${intercepts.find(({ sent }) => sent.length).sent.join(", ")}) — answerTo(…, { sent: { … } })`);
    if (intercepts.some(({ query }) => query.length) && !/\bquery\s*:/.test(body)) findings.push(`its route checks what the page asked for (query: ${intercepts.find(({ query }) => query.length).query.join(", ")}) — answerTo(…, { query: { … } })`);
    for (const status of new Set(intercepts.map(({ status }) => status).filter(Boolean))) {
      if (!new RegExp(`\\bstatus\\s*:\\s*${status}\\b`).test(body)) findings.push(`its route expects ${status} — answerTo(…, { status: ${status} })`);
    }
  }
  if (routes.every(({ kind }) => kind === "no-request" || kind === "screen-only") && (listens || /\bwhenAnswered\(/.test(body))) {
    findings.push(`its route is ${routes[0].kind} — the browser decides alone: nothing is listened to (no answerTo / whenAnswered)`);
  }

  // A client read in a check step: only the reads the routes name. A read in a Setup step whose result
  // an expectation uses is a check under another name; a Setup step that creates (and cleans up) is not.
  const reads = [...body.matchAll(READS)].filter((match) => !isPrepOrCleanup(stepAt(match.index)?.title));
  const allowed = routes.filter(({ read }) => read).length;
  if (reads.length > allowed) {
    findings.push(`${reads.length} client read(s) in its checks — ${allowed ? `only the ${allowed} read(s) its routes name` : "none: the action's answer holds the data (answerTo), the screen is checked against the case's data"}; a rule's oracle comes from a fixture or the app's helper, never a spec step (${why} §9)`);
  }
  for (const match of body.matchAll(/(?:const|let)\s+(\[[^\]]*\]|\{[^}]*\}|[\w$]+)\s*=\s*await\s+test\.step\(\s*(["'`])((?:\\.|(?!\2)[^\\])*)\2/g)) {
    if (!/^Setup:/.test(match[3])) continue;
    // The step runs to the next step; after it, the rest of the test.
    const end = steps.find((step) => step.at > match.index + match[0].length)?.at ?? body.length;
    const stepText = body.slice(match.index, end);
    if (!new RegExp(READS.source).test(stepText) || /\bcleanup\.(?:undo|add)\(/.test(stepText)) continue;
    const later = statementsOf(body.slice(end)).map(({ text }) => text).filter((text) => /\bexpect\w*\(|\.to[A-Z]\w*\(/.test(text));
    const checked = namesOf(match[1]).filter((name) => later.some((text) => new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, "\\$")}\\b`).test(text)));
    if (checked.length) {
      findings.push(`step "${match[3]}" reads ${checked.join(", ")} and an expectation checks it — a read whose result is expected is a check, not setup: take it from the action's answer (answerTo), or as the route's one read; a Setup step that creates data registers its cleanup (${why} §6)`);
    }
  }

  // The screen against the answer alone only for stand data (a check: route); known values are expected from the case's data.
  if (!routes.some(({ check }) => check)) {
    for (const match of body.matchAll(/(?:const|let)\s+([\w$]+)\s*=\s*await\s+answerTo\(/g)) {
      if (new RegExp(`\\bshown\\w*\\(\\s*${match[1]}\\s*\\)`).test(body)) findings.push(`shown…(${match[1]}) compares the screen with the answer — expect it from the case's data (shown…(caseData, ${match[1]}) for what only the server knows); the answer alone is shown only for stand data, a check: route (${why} §6)`);
    }
  }

  // Each routed step showing a kind has a check of that kind: one check never stands for every step.
  const checks = checkText(body, steps);
  const helpers = (checks.match(new RegExp(HELPER.source, "g")) ?? []).length;
  for (const kind of Object.keys(KIND_PROOF)) {
    const needed = new Set(routes.filter(({ screen }) => screen.some((token) => token.kind === kind)).map(({ step }) => step ?? 0)).size;
    if (!needed) continue;
    const proved = (checks.match(KIND_PROOF[kind]) ?? []).length + helpers;
    const shown = kind !== "value" || helpers > 0 || /\bshown\w*\(/.test(checks);
    if (proved >= needed && shown) continue;
    findings.push(
      needed > 1
        ? `its routes show a ${kind} in ${needed} steps, the test checks ${proved} — ${KIND_WORDS[kind]}, in each routed step`
        : `its route shows a ${kind} — ${KIND_WORDS[kind]}`,
    );
  }
  return findings;
}

/** An API test against its routes: the stand-data rule it names, a status other than 200. */
function apiRouteFindings(body, routes) {
  const findings = [];
  for (const { check, status } of routes) {
    const rule = check && /^[\w$]+/.exec(check)[0];
    if (rule && !new RegExp(`(^|[^\\w$.])${rule.replace(/\$/g, "\\$")}\\(`).test(body)) findings.push(`its route proves stand data with check: ${check} — the test calls ${rule} on the answer`);
    if (status && status !== 200 && !new RegExp(`\\b${status}\\b`).test(body)) findings.push(`its route expects ${status} — the test checks that status`);
  }
  return findings;
}

function checkRouteBodies(_files, report, ctx) {
  const bodies = new Map();
  for (const { spec, owner, test, index, scenario, written } of ctx.routedTests()) {
    if (scenario.level && owner !== scenario.level) continue;
    if (!bodies.has(spec)) bodies.set(spec, testsOf(read(spec)));
    // The test as its source writes it: its body, and its title as written (the list's is unescaped).
    const { body = "", title = test.title } = bodies.get(spec)[index] ?? {};
    const say = (message) => (written ? report.fail(spec, message) : report.warn(spec, message));
    const routeLines = scenario.routes.map(({ line }) => line).join(" | ");
    for (const finding of owner === "API" ? apiRouteFindings(body, scenario.routes) : routeFindings(body, scenario.routes)) say(`"${title}" — ${finding} (${scenario.plan}: Route ${routeLines})`);
  }
}

export const packRouteRules = [checkRouteBodies];
