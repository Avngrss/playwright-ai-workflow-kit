/**
 * What moved under a red test since its app's last green run — read from git, never guessed. A test turns red when
 * something changed: the test, the product or the stand. Git tells the first two:
 *
 *   - the test: its spec, its plan or a support file it imports (the test list's `files[].imports`) changed since that
 *     day — committed, or changed on this machine and not committed;
 *   - the product, where it failed: a commit in one of the app's product sources added or removed a needle the
 *     failure names — a text, a test id, an API path (`git log -S`; test files alone never count);
 *   - searched, found nothing: a fact too. Nothing to search (no needle) says nothing about the product.
 *
 * Language-neutral: the pack's reporter takes the needles out of its own error text and calls `whatMoved` (the TS
 * reporter imports this module; the Python plugin runs it as a JSON filter — `node scripts/report/what-moved.mjs`
 * with the request on stdin, the answers on stdout). The sources and the day come from reports/product-since.json
 * (test:regression writes it before the run; AQA_PRODUCT_SINCE names it). Contract: scripts/pack/contracts.md
 * §What moved.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ticketKeyPattern } from "../agent/product-since.mjs";

/** At most this many needles are searched per test, each `git log -S` within GIT_TIMEOUT. */
export const MAX_NEEDLES = 6;
const GIT_TIMEOUT = 20_000;

const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: GIT_TIMEOUT, maxBuffer: 16 * 1024 * 1024, windowsHide: true });

/**
 * The strings searched in the product for a failure's needles `{ texts, testIds, apiPaths }`: a text or a test id as
 * written (a short single word in quotes — `"Save"` — bare it is in too many lines), an API path by its last literal
 * segment (`/api/orders/42/notes` → `/notes`); numbers, ids and placeholders left out; MAX_NEEDLES at most.
 */
export function searchNeedles({ texts = [], testIds = [], apiPaths = [] } = {}) {
  const shaped = [...texts, ...testIds]
    .map((text) => String(text).trim())
    .filter((text) => text.length >= 3 && !/^\d+$/.test(text))
    .map((text) => (!/\s/.test(text) && text.length < 8 ? `"${text}"` : text));
  const apis = apiPaths.flatMap((address) => {
    const last = String(address)
      .split(/[?#]/)[0]
      .split("/")
      .filter((segment) => segment && segment !== "api" && !/^(\d+|[\da-f-]{8,}|\{.+\}|<.+>|:\w+)$/i.test(segment))
      .at(-1);
    return last && last.length >= 4 ? [`/${last}`] : [];
  });
  return [...new Set([...shaped, ...apis])].slice(0, MAX_NEEDLES);
}

const isTestFile = (file) => /\.(test|spec|stories)\.[a-z]+$|(^|\/)(__tests__|tests?)\/|(^|\/)test_[^/]+\.py$|_test\.py$/i.test(file);

/** The newest product commit since `since` that added or removed a needle — test files alone never count. */
function productChange(sources, needles, since, keyPattern) {
  let found;
  for (const source of sources) {
    for (const needle of needles) {
      let log;
      try {
        log = git(source.repo, ["log", source.ref, `--since=${since}`, `-S${needle}`, "--format=%x1e%h %ad %s", "--date=short", "--name-only", "--", ...(source.folder ? [source.folder] : [])]);
      } catch {
        continue;
      }
      for (const chunk of log.split("\x1e").filter((part) => part.trim())) {
        const [head, ...names] = chunk.split("\n").map((line) => line.trim());
        const [, commit, date, subject] = /^(\S+) (\S+) (.*)$/.exec(head) ?? [];
        const files = names.filter(Boolean).filter((file) => !isTestFile(file));
        if (!commit || !files.length) continue;
        if (!found || date > found.date) found = { ticket: new RegExp(`\\b${keyPattern}\\b`).exec(subject)?.[0] ?? null, commit, subject, date, repo: source.name, files: files.slice(0, 3), needle };
        break;
      }
    }
  }
  return found;
}

/** The test, its plan or what it imports — changed since `since`: uncommitted on this machine first, else the newest commit. */
function testChange(home, files, since) {
  const relative = [...new Set(files.filter(Boolean).map((file) => path.relative(home, path.resolve(home, file)).split(path.sep).join("/")))];
  if (!relative.length) return undefined;
  try {
    const local = git(home, ["status", "--porcelain", "--", ...relative]).split("\n").filter(Boolean).map((line) => line.slice(3).trim());
    if (local.length) return { commit: null, local: true, files: local.slice(0, 3) };
    const [chunk] = git(home, ["log", `--since=${since}`, "--format=%x1e%h %s", "--name-only", "--", ...relative]).split("\x1e").filter((part) => part.trim());
    if (!chunk) return undefined;
    const [head, ...names] = chunk.split("\n").map((line) => line.trim());
    return { commit: head, local: false, files: names.filter(Boolean).slice(0, 3) };
  } catch {
    return undefined;
  }
}

/**
 * What moved under one red test (see the top of this file). `file`, `plan` and `imports` as the test list gives them
 * (from the test home); `needles` = { texts, testIds, apiPaths }; `sources` [{ name, repo, folder, ref }] and `since`
 * from reports/product-since.json. Returns { since, sources: [names], test: {…} | null, product: {…} | null, searched }.
 */
export function whatMoved({ home, file, plan, imports = [], needles, sources, since, keyPattern = "[A-Z][A-Z0-9]+-\\d+" }) {
  const searched = searchNeedles(needles);
  return {
    since,
    sources: sources.map(({ name }) => name),
    test: testChange(home, [file, plan, ...imports], since) ?? null,
    product: (searched.length && productChange(sources, searched, since, keyPattern)) || null,
    searched: searched.length > 0,
  };
}

/** reports/product-since.json (or the file AQA_PRODUCT_SINCE names) — undefined when the run did not look. */
export function productSince(home) {
  const file = process.env.AQA_PRODUCT_SINCE || path.join(home, "reports", "product-since.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Every red test of a run at once: `tests` [{ id, app, file, plan, imports, needles }] → [{ id, moved }], `moved` null
 * for an app the run did not look at (no product source, nothing readable).
 */
export function whatMovedOfRun(home, tests) {
  const looked = productSince(home)?.apps ?? {};
  const keyPattern = ticketKeyPattern(home);
  return tests.map(({ id, app, ...test }) => {
    const at = looked[app];
    return { id, moved: at ? whatMoved({ home, ...test, sources: at.sources, since: at.since, keyPattern }) : null };
  });
}

/**
 * The tests with what their spec imports and the plan it implements, from the active pack's test list, where the
 * caller did not give them (`imports` / `plan` absent); a spec the lister cannot read keeps none.
 */
export async function withSpecFacts(home, tests) {
  const relative = (file) => path.relative(home, path.resolve(home, file)).split(path.sep).join("/");
  const missing = [...new Set(tests.filter((test) => !Array.isArray(test.imports) || test.plan === undefined).map(({ file }) => relative(file)))];
  if (!missing.length) return tests;
  let listed = [];
  try {
    const { loadPack } = await import(new URL("../pack/index.mjs", import.meta.url).href);
    listed = (await loadPack(home)).listTests({ files: missing }).files ?? [];
  } catch {
    // No pack or a spec it cannot read: the test alone.
  }
  return tests.map((test) => {
    const entry = listed.find((each) => each.file === relative(test.file));
    return { ...test, imports: Array.isArray(test.imports) ? test.imports : (entry?.imports ?? []), plan: test.plan !== undefined ? test.plan : (entry?.plan ?? null) };
  });
}

// The JSON filter: `{ "home"?: "<test home>", "tests": [ … ] }` on stdin → `[{ id, moved }]` on stdout. A test without
// `imports` or `plan` gets them from the pack's test list (withSpecFacts).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const request = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  const home = path.resolve(request.home ?? process.cwd());
  const answers = whatMovedOfRun(home, await withSpecFacts(home, request.tests ?? []));
  process.stdout.write(`${JSON.stringify(answers)}\n`);
}
