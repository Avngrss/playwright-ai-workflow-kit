import { expect, test as base } from "./base.fixture";
import { knownBugOf } from "../setup/known-bugs";

/**
 * Reporting layer of the fixture chain. The report's tree (platform › area › feature › layer) and
 * each test's severity are applied by the reporter (src/reporting/report-tree.ts) from the
 * spec's folder and the plan scenario its title names — so a test that fails before its body still lands in its place,
 * and specs need no Allure calls. Links come from the test's annotations (`tms` for its manual
 * case); extra text goes through testInfo.attach — see the code rule (agents/rules/code.md, reporting part).
 */
export const test = base.extend<{ knownBug: void }>({
  // A test listed in specs/known-bugs.md is expected to fail on its bug: the reporter shows it grey while it fails
  // at the listed step, red when it fails anywhere else. When it passes it is green, the run too — the report tags it
  // "looks fixed" and the summary asks to retest the ticket. Once it has passed on this machine
  // (state/known-bugs-fixed.json) its row no longer expects a failure: failing at its step again is red — it came back.
  knownBug: [
    async ({}, use, testInfo) => {
      // The other browsers' projects (firefox:, webkit:, mobile:) run UI tests — their rows say UI.
      const project = testInfo.project.name.split(":")[0];
      const layer = ["firefox", "webkit", "mobile"].includes(project) ? "ui" : project;
      const bug = knownBugOf(testInfo.title, layer);
      if (bug) {
        testInfo.annotations.push({ type: "known-bug", description: JSON.stringify(bug) });
        if (!bug.cameBack) testInfo.fail(true, `${bug.ticket} — fails at step "${bug.step}"`);
      }
      await use();
      if (bug && testInfo.status === "passed") testInfo.expectedStatus = "passed";
    },
    { auto: true, box: true },
  ],
});

export { expect };
