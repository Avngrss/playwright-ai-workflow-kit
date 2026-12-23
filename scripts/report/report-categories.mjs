// The report's Categories tab (allurerc.mjs imports it): every failure under its verdict — the first line of its
// message — and inside it by its cause. The verdicts are core's (scripts/report/causes.json), in its order: who acts
// first. A verdict says what moved under the test since its last green run (the test, the product where it failed,
// nothing found — scripts/report/what-moved.mjs); whether a change was intended, its ticket decides. A known bug's test
// that passes ("Known bug looks fixed") is green, not a failure: the tab never lists it — its `looks fixed` tag and the
// run's summary do.
import fs from "node:fs";

const { verdicts } = JSON.parse(fs.readFileSync(new URL("./causes.json", import.meta.url), "utf8"));

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const categories = {
  rules: [
    ...verdicts.filter((verdict) => !verdict.startsWith("Known bug looks fixed")).map((verdict) => ({
      name: verdict,
      matchers: { message: new RegExp(`^${escaped(verdict)}\\n`) },
      groupBy: [{ label: "cause" }],
      groupByMessage: false,
    })),
    { name: "Unstable — passed on a retry", matchers: { flaky: true } },
  ],
};
