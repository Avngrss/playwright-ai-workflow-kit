import { apiPlatforms, at, caseIdsOf, inProgress, ROOT, specsIn } from "./context.mjs";
import { ownersOfRoute, readPlans } from "./plans.mjs";

/**
 * One scenario, one owner, one test, proven as its routes say (docs/Layer Routing Algorithm.md).
 * A plan's ready scenario has its `Route:` lines — one, or one per step
 * — that hold the formula and agree with its `Level:`; its test lives in that owner's folder and
 * checks what the routes name: the action's answer (and what it sent) through answerTo / answersTo,
 * no second read of it, nothing listened to when the browser decides alone, a screen check of each
 * kind in each routed step; an API test calls its stand-data rule. The gate checks the
 * test's structure, not which field a helper compares — that stays the review's, against the route.
 * A feature plan says what its owner check found; an app with an API never gets a plan with no API
 * scenario and no word on why. What is being written fails; what was written before routing is warned —
 * listed to rework, never blocking the gate.
 */

const why = "docs/Layer Routing Algorithm.md";

// Where an API scenario comes from when no screen shows the result (plans.md §Layers — the owner check).
const API_PLACES = ["other inputs", "access", "contract"];

function checkOwners(files, report) {
  const changed = inProgress("specs");
  const withApi = apiPlatforms();
  for (const { plan, app, journey, owners, cases, notNow } of readPlans(ROOT)) {
    // A journey plan has no `## Owners`: E2E owns each of its blocks.
    if (journey || (!cases.length && !notNow.length)) continue;
    const file = at(...plan.split("/"));
    const say = (message) => (!changed || changed.has(file) ? report.fail(file, message) : report.warn(file, message));
    if (!owners?.line) {
      say(`no "## Owners" with its "- found: UI <n> · API <n> · E2E <n> — <why>" line — what the owner check found (plans.md §Plan body)`);
      continue;
    }
    if (!owners.counts || owners.why.startsWith("<")) {
      say(`"found: ${owners.line}" does not read as "UI <n> · API <n> · E2E <n> — <why>" with each <…> filled (plans.md §Plan body)`);
      continue;
    }
    if (owners.counts.API > 0 || !withApi.has(app)) continue;
    // An agent that plans every case on the screen says, place by place, why no API scenario exists — a reason
    // of a few words from what it saw ("one role, no ids in the address"), never a bare "none".
    const reasonOf = (place) => new RegExp(`\\b${place}:\\s*([^·]*)`, "i").exec(owners.why)?.[1].trim() ?? "";
    const unsaid = API_PLACES.filter((place) => {
      const reason = reasonOf(place);
      return !reason || reason.startsWith("<") || reason.split(/\s+/).length < 3 || /^(none|n\/a|no|nothing|-|—)\W*$/i.test(reason);
    });
    if (unsaid.length) {
      say(`${app} has an API (specs/project-map.md), and "found:" names no API scenario — say why for each place one comes from, a reason of a few words from the live check, never a bare "none": "API 0 · … — none · other inputs: <why> · access: <why> · contract: <why>" (not said: ${unsaid.join(", ")}) (plans.md §Layers, the owner check)`);
    }
  }
}

function checkPlanRoutes(files, report) {
  const changed = inProgress("specs");
  for (const { plan, cases } of readPlans(ROOT)) {
    const file = at(...plan.split("/"));
    const written = !changed || changed.has(file);
    const say = (message) => (written ? report.fail(file, message) : report.warn(file, message));
    for (const { title, level, needs, routes } of cases.filter((entry) => /^ready/i.test(entry.status))) {
      if (!routes.length) {
        say(
          needs?.length > 1
            ? `"${title}" is planned on ${needs.join("+")} — one expected result proven twice: split the case into scenarios, each with one owner and its "Route:" line (${why} §4, §7); a feature's first refresh routes its whole plan`
            : `"${title}" has no "Route:" line — how its one test proves it: api / intercept / no-request / screen-only (${why} §7); a feature's first refresh routes its whole plan`,
        );
        continue;
      }
      if (!level) say(`"${title}" has no "Level:" — the scenario's one owner: API, UI or E2E (${why} §4)`);
      if (routes.length > 1 && routes.some(({ step }) => step === null)) {
        say(`"${title}" has ${routes.length} routes — label each with its step: "- Route (step 2): …" (${why} §7)`);
      }
      for (const route of routes) {
        for (const problem of route.problems) say(`"${title}" — Route "${route.line}": ${problem} (${why} §7)`);
        if (route.kind && level && !ownersOfRoute(route).includes(level)) {
          say(`"${title}" — Level ${level} with a route starting "${route.kind}": an api route belongs to an API scenario, every other to UI or E2E (${why} §4)`);
        }
      }
    }
  }
}

/**
 * Each listed test of a routed ready scenario (ctx.testList against the plans): the test, its spec, its layer, the
 * scenario (with its plan and routes) and whether the spec is being written now — read once per gate run. A test
 * matches by its case id and scenario, or — a plan without TMS ids — by its title. A screenshot checkpoint of its own
 * file checks how a state looks, not the scenario's route. The language pack reads each matched test's body against
 * its routes (scripts/pack/ts/gate/routes.mjs, through ctx.routedTests()).
 */
export function routedTests(ctx) {
  if (ctx.routed) return ctx.routed;
  ctx.routed = [];
  const plans = readPlans(ROOT);
  if (plans.length === 0) return ctx.routed;
  const scenarios = new Map();
  for (const { plan, app, cases } of plans) {
    for (const entry of cases.filter((item) => item.routes.length && /^ready/i.test(item.status))) {
      const keys = entry.ids.length ? entry.ids.map((id) => `${app}|${id}|${entry.scenario}`) : [`${app}|title|${entry.title}`];
      for (const key of keys) scenarios.set(key, { plan, ...entry });
    }
  }
  const changed = inProgress("tests");
  for (const spec of specsIn(ctx.testList, "api", "ui", "e2e")) {
    const [layer, app] = spec.parts;
    const written = !changed || changed.has(spec.path);
    spec.tests.forEach((test, index) => {
      if (test.visualCheckpoint) return;
      const ids = caseIdsOf(test);
      const keys = ids.length ? ids.map((id) => `${app}|${id}|${test.scenario ?? ""}`) : [`${app}|title|${test.title}`];
      const scenario = keys.map((key) => scenarios.get(key)).find(Boolean);
      if (scenario) ctx.routed.push({ spec: spec.path, file: spec.file, layer, owner: layer.toUpperCase(), test, index, scenario, written });
    });
  }
  return ctx.routed;
}

function checkTestRoutes(_files, report, ctx) {
  for (const { spec, layer, owner, test, scenario, written } of routedTests(ctx)) {
    if (scenario.level && owner !== scenario.level) {
      (written ? report.fail : report.warn)(spec, `"${test.title}" is in tests/${layer}, but ${scenario.plan} gives the scenario to ${scenario.level} — one scenario, one test in its owner's folder (${why} §4)`);
    }
  }
}

export const routeRules = [checkOwners, checkPlanRoutes, checkTestRoutes];
