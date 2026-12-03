import { caseIdsOf, inProgress, rel, specsIn } from "./context.mjs";

/**
 * The same thing twice (agents/rules/code.md "No repeats"), checked for what is being written now
 * against the whole suite: one scenario of a manual case automated by two tests, read from the test list. Lines
 * copied and the same code in two apps are read in the source by the language pack (scripts/pack/ts/gate/repeats.mjs).
 */

function checkCaseTwice(_files, report, { testList, pack }) {
  // One scenario, one test (docs/Layer Routing Algorithm.md): a case is one scenario or several
  // ("TC-101 · S2 · …"), each automated by one test in its owner's folder. Two tests of one
  // scenario — an API and a UI one included — prove it twice; the old part after " — " no longer
  // tells them apart. A screenshot checkpoint in a file of its own (-visual.ui.spec.ts in TypeScript) checks how a
  // state looks, not the scenario, and is no second test of it. A case's scenarios live in its one
  // feature, so the same case in a second feature is written again whatever its scenario. A journey
  // (tests/e2e) crosses features by design and is left out of that. A pair no spec being written
  // touches was written before routing: it is listed to rework (a warning), never blocking the gate —
  // a new or changed one fails.
  const changed = inProgress("tests");
  const byScenario = new Map();
  const byFeature = new Map();
  for (const { path: spec, parts, tests } of specsIn(testList, "api", "ui", "e2e")) {
    const [layer, app, area, feature] = parts;
    const home = feature && !pack.layout.isSpec(feature) ? `${area}/${feature}` : area;
    for (const test of tests) {
      if (test.dynamicTitle) continue; // a title built in code: one test per data row
      const { title, visualCheckpoint: visual } = test;
      for (const id of caseIdsOf(test)) {
        const key = `${app}|${id}|${test.scenario ?? ""}`;
        if (!visual) byScenario.set(key, [...(byScenario.get(key) ?? []), { spec, title }]);
        if (layer !== "e2e") byFeature.set(`${app}|${id}`, [...(byFeature.get(`${app}|${id}`) ?? []), { spec, title, home }]);
      }
    }
  }
  const touched = (tests) => !changed || tests.some(({ spec }) => changed.has(spec));
  const listOf = (tests) => tests.map(({ spec, title }) => `"${title}" (${rel(spec)})`).join(", ");
  const reported = new Set();
  for (const [key, tests] of byScenario) {
    if (tests.length < 2) continue;
    const [app, id, scenario] = key.split("|");
    const which = scenario ? `scenario ${scenario} of case ${id}` : `case ${id}`;
    reported.add(`${app}|${id}`);
    for (const spec of new Set(tests.map(({ spec }) => spec))) {
      if (touched(tests)) {
        report.fail(spec, `${which} is automated twice — ${listOf(tests)}: one scenario, one test in its owner's folder — the UI test checks the answer of its own action, never an API twin (docs/Layer Routing Algorithm.md §6); a case of several obligations is split into scenarios "<case id> · S<n> · …"; a case another feature already automates is not written again (the plan skill, "Already automated")`);
      } else {
        report.warn(spec, `${which} is tested twice, written before routing — ${listOf(tests)}: to rework — a refresh of its feature merges the pair into the owner's one test (the plan skill, "A later pass, an alignment, a refresh")`);
      }
    }
  }
  for (const [key, tests] of byFeature) {
    const homes = new Set(tests.map(({ home }) => home));
    if (homes.size < 2 || reported.has(key) || !touched(tests)) continue;
    const id = key.split("|")[1];
    for (const spec of new Set(tests.map(({ spec }) => spec))) {
      report.fail(spec, `case ${id} is automated in ${homes.size} features — ${listOf(tests)}: a case and its scenarios belong to one feature; a case another feature already automates is a Not now "Covered by <its spec>" line, never written again (the plan skill, "Already automated")`);
    }
  }
}

export const repeatRules = [checkCaseTwice];
