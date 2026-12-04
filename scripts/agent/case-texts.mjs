/**
 * case:texts — before a plan's confirm: does the product still show the texts its cases expect? Each quoted text of a
 * planned case's steps ("Order placed", "No access to this store") is looked for in the product's source on its
 * default branch — the texts a screen shows live there (a translation file, a component). A text found nowhere is the
 * first sign the case is older than the product: the confirm's "case outdated" row says so before a test is written
 * (agents/rules/plans.md §Confirm before any code).
 *
 *   npm run case:texts -- <app> [--repo <product repo>] [--ref <ref>] [--path <folder>] [--feature <slug>]
 *
 * <app>       the plans of specs/<app>/ and specs/e2e/<app>/ (every feature, or --feature <slug> only)
 * --repo, --path, --ref  default from the app's first `product source: <repo> [<folder>] [<ref>]` line (its web app, in
 *             the map's ```app-wide block); a flag overrides its part. Neither line nor --repo → the usage line.
 * --repo      the product repo whose screens the cases describe (a path on this machine, from the test home); fetched
 *             first, read at --ref (default: its origin's default branch) — never its working tree, often behind or on
 *             another branch
 * --path      limits the search to one folder of the repo (its web app)
 * Read-only: `git fetch` and `git grep` in the product repo, nothing written anywhere.
 *
 * Prints per case the texts not found, then a count. A text the case quotes from data (a name, an amount) is missing by
 * nature — the plan reads the list, it never acts on it alone. Exit 0 when it ran (a hint, never a verdict); 1 on a
 * wrong call.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPlans } from "../gate/plans.mjs";
import { fetchOf, LOGIN_WORDS, NO_PROMPT, productSourcesOf, refOf } from "./product-since.mjs";

const USAGE = "npm run case:texts -- <app> [--repo <product repo>] [--ref <ref>] [--path <folder>] [--feature <slug>]";

/** "…" and “…” in a step's action or expectation: three characters or more, not a bare number or a path. */
const QUOTED = /["“]([^"”\n]{3,120})["”]/g;
export const textsOf = (step) =>
  [...step.text.matchAll(QUOTED)].map(([, text]) => text.trim()).filter((text) => !/^[\d\s.,:%$€-]+$/.test(text) && !/^\/|\.\w{2,4}$/.test(text));

function main(args) {
  const flag = (name) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const app = args.find((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"));
  const ROOT = process.cwd();
  const source = app && !flag("repo") ? productSourcesOf(ROOT, app)[0] : undefined;
  const given = flag("repo") ?? (source && path.relative(ROOT, source.repo));
  if (!app || !given) {
    const why = app ? `${app} has no \`product source:\` line in its \`\`\`app-wide block (specs/project-map.md) — add one, or pass --repo` : "name the app";
    console.log(`case:texts: ${why}\n${USAGE}`);
    process.exit(1);
  }
  const repo = path.resolve(ROOT, given);
  if (!fs.existsSync(repo)) {
    console.log(`case:texts: no product repo at ${repo} — clone it there, or fix the app's \`product source:\` line (or --repo)`);
    process.exit(1);
  }
  const git = (...rest) => execFileSync("git", ["-C", repo, ...rest], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: NO_PROMPT });
  const fetch = fetchOf({ repo });
  if (fetch.login) {
    console.log(`case:texts: ${repo} not read — ${LOGIN_WORDS}`);
    process.exit(1);
  }
  if (!fetch.fetched) console.log(`! git fetch failed in ${repo} — read as it is locally`);
  const ref = flag("ref") ?? refOf({ repo, ref: source?.ref ?? "origin/HEAD" });
  const scope = flag("path") ?? source?.folder;
  const feature = flag("feature");

  const found = new Map();
  const inProduct = (text) => {
    if (!found.has(text)) {
      try {
        git("grep", "-q", "-F", "-i", text, ref, "--", ...(scope ? [scope] : []));
        found.set(text, true);
      } catch {
        found.set(text, false);
      }
    }
    return found.get(text);
  };

  let checked = 0;
  let missing = 0;
  for (const plan of readPlans(ROOT, app)) {
    if (feature && !plan.plan.split("/").includes(feature) && path.basename(plan.plan, ".md") !== feature) continue;
    for (const planned of plan.cases) {
      const texts = [...new Set(planned.steps.flatMap(textsOf))];
      checked += texts.length;
      const absent = texts.filter((text) => !inProduct(text));
      if (!absent.length) continue;
      missing += absent.length;
      console.log(`${plan.plan} #${planned.number} ${planned.written.join(", ") || planned.title} — missing: ${absent.map((text) => `"${text}"`).join("; ")}`);
    }
  }
  console.log(`case:texts ${app} — ${checked} quoted text(s) checked in ${given} at ${ref}${scope ? ` (${scope})` : ""}; ${missing} not found${missing ? ' — each a "case outdated: <text>" row of the confirm, once its source is read' : ""}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
