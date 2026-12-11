/**
 * The TypeScript + Playwright language pack (scripts/pack/contracts.md): what core asks of a test language, answered
 * for `*.spec.ts` files. The test list is read from the source alone — no runner, no type check — so it works on a
 * spec that does not compile and on any git revision (`sources`). Built on the pack's own readers (ts/reader.mjs,
 * ts/gate/reading.mjs): one reading of a spec for the gate, verify and the list. The gate rules that read the source
 * itself live in ts/gate/ (`gateRules`).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { listFiles } from "../gate/context.mjs";
import { CASE_PREFIX, planOf, scenarioOf } from "../gate/plans.mjs";
import { collectFiles, PER_APP_KINDS } from "./ts/files.mjs";
import { gateRules } from "./ts/gate/index.mjs";
import { rulesSaid } from "./ts/gate/said.mjs";
import { blankTexts, CHECK_CALL } from "./ts/gate/reading.mjs";
import { closeOf, isVisualCheckpoint, locksOf, roleAt, tagsOf, testsOf } from "./ts/reader.mjs";
import { addApp, apiTypes, draftSpec } from "./ts/hooks.mjs";
import { lookAt } from "./ts/look.mjs";
import { expectationOf, spoilOf, statesExpected } from "./ts/spoil.mjs";
import { argsOf, dataSweep, dropFromLastFailed, ensureBrowsers, installBrowsers, lastFailed, runTests, standFind, typecheck } from "./ts/run.mjs";

export const language = "ts";

const ROOT = process.cwd();
const posix = (file) => file.replace(/\\/g, "/");
const fromRoot = (file) => posix(path.relative(ROOT, path.resolve(ROOT, file)));
const SPEC = /\.spec\.ts$/;
const LAYERS = new Set(["api", "ui", "e2e", "smoke"]);

const lineStarts = (source) => [0, ...[...source.matchAll(/\n/g)].map((match) => match.index + 1)];
/** The 1-based line holding an offset. */
const lineAt = (starts, offset) => starts.findLastIndex((start) => start <= offset) + 1;
/** Where the call whose bracket opens at or after `from` ends — the source's end when it never closes. */
const endOf = (source, from) => {
  const open = source.slice(from).search(/[([{]/);
  const end = open === -1 ? -1 : closeOf(source, from + open);
  return end === -1 ? source.length - 1 : end;
};
/** A title as the runner names it: its escapes read. */
const unescaped = (title) => title.replace(/\\(.)/g, "$1");

/**
 * The files under src/ a spec imports itself (`src/…` or a relative path), from the test home with forward slashes —
 * the support code a change of which can break its tests (verify widens a `spec:line` to the whole spec for it).
 */
function importsIn(text, file) {
  const named = [...text.matchAll(/^\s*(?:import|export)\b[^;'"`]*?\bfrom\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)].map((match) => match[1] ?? match[2]);
  return named.flatMap((name) => {
    const base = name.startsWith("src/") ? name : name.startsWith(".") ? posix(path.relative(ROOT, path.resolve(ROOT, path.dirname(file), name))) : undefined;
    if (!base?.startsWith("src/")) return [];
    const found = [base, `${base}.ts`, `${base}.mts`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`].find((candidate) => fs.existsSync(path.join(ROOT, candidate)) && fs.statSync(path.join(ROOT, candidate)).isFile());
    return found ? [found] : [];
  });
}

/** Where a spec sits: tests/<layer>/<app>/<area>/<feature>/<file> · tests/e2e/<app>/<area>/<journey>.e2e.spec.ts · tests/smoke/<file>. */
function placeOf(file) {
  const parts = file.split("/");
  const layer = parts[0] === "tests" && LAYERS.has(parts[1]) ? parts[1] : null;
  const feature = layer === "api" || layer === "ui" ? parts.length === 6 : false;
  const journey = layer === "e2e" && parts.length === 5 ? parts[4].replace(/\.e2e\.spec\.ts$/, "") : null;
  return {
    layer,
    app: layer && layer !== "smoke" && parts.length > 3 ? parts[2] : null,
    area: feature || journey ? parts[3] : null,
    feature: feature ? parts[4] : null,
    journey,
    plan: feature || journey ? planOf(file, layout) : null,
  };
}

/**
 * The cases a test links in its own options, each with what is written: tms(101) · tms("TC-101") · a spelled
 * `{ type: "tms", description: "<url>" }`. The keys are exactly caseLinksIn's (ts/reader.mjs), in its order — what the
 * gate has always read as the test's cases. A link built in code (tms(id), a `${…}` URL, a description from a
 * variable) has no value in the source: { key: null, url: null, dynamic: true }; a spelled URL whose case number does
 * not read keeps its url with key null.
 */
function casesOf(options) {
  const found = [];
  const keyOfCall = new RegExp(`^\\s*["'\`]?(?:${CASE_PREFIX})?(\\d+)`);
  for (const call of options.matchAll(/\btms\(/g)) {
    const after = options.slice(call.index + call[0].length);
    const argument = /^\s*([^)]*?)\s*\)/.exec(after)?.[1] ?? after.split("\n")[0].trim();
    const key = keyOfCall.exec(after)?.[1];
    if (key) found.push({ key, written: argument.replace(/^["'`]|["'`]$/g, ""), url: null, dynamic: false });
    else found.push({ key: null, written: argument, url: null, dynamic: true });
  }
  for (const [, quoted, , name] of options.matchAll(/type:\s*["'`]tms["'`]\s*,\s*description:\s*(?:((["'`])(?:\\.|(?!\2)[^\\])*\2)|([\w$.]+))/g)) {
    const text = quoted?.slice(1, -1);
    const read = quoted && /^["'`]([^"'`$]+)["'`]/.exec(quoted)?.[1];
    if (text !== undefined && !text.includes("${")) found.push({ key: (read && /(\d+)\D*$/.exec(read)?.[1]) || null, written: text, url: text, dynamic: false });
    else found.push({ key: null, written: quoted ?? name, url: null, dynamic: true });
  }
  const seen = new Set();
  // One entry per key, as caseLinksIn counts them; every link without a key kept.
  return found.filter((link) => link.key === null || (!seen.has(link.key) && seen.add(link.key)));
}

/**
 * The folder a spec's case links take — `const tms = caseLinks("<folder>")`, the `{folder}` of the map's case link —
 * when the source spells it (a text or a number); null when it gives none or builds it in code.
 */
function caseFolderOf(source) {
  const given = /^[ \t]*(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*=\s*caseLinks\(\s*([^)]*?)\s*\)/m.exec(source)?.[1];
  if (!given) return null;
  return /^(["'`])([^"'`$]*)\1$/.exec(given)?.[2] ?? (/^\d+$/.test(given) ? given : null);
}

/** Why a quarantined test is off: the nearest `// flaky: …` / `// wip: …` above it, else one anywhere in the spec (the gate reads it so). */
function quarantineReasonOf(lines, line, tags) {
  for (const tag of ["flaky", "wip"].filter((name) => tags.has(`@${name}`))) {
    const reason = new RegExp(`//\\s*${tag}\\s*:\\s*(\\S.*)$`);
    const above = lines.slice(0, line).reverse().map((text) => reason.exec(text)?.[1]).find(Boolean);
    const anywhere = lines.map((text) => reason.exec(text)?.[1]).find(Boolean);
    if (above ?? anywhere) return (above ?? anywhere).trim();
  }
  return null;
}

/** Each `test.step("…", …)` between two offsets, nested ones too: its title and the lines its call spans. */
function stepsIn(source, starts, from, to) {
  return [...source.slice(0, to + 1).matchAll(/\btest\.step\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)]
    .filter((match) => match.index >= from)
    .map((match) => ({ title: unescaped(match[2]), line: lineAt(starts, match.index), endLine: lineAt(starts, endOf(source, match.index + "test.step".length)) }));
}

/**
 * Each check between two lines — `expect(…)`, `expect.soft(…)`, `expect.poll(…)` with its matcher chain
 * (reading.mjs CHECK_CALL), and an answer checked where the action runs — `answerTo(…)`, `answersTo(…)`,
 * `answerToOn(page)(…)` with its `has` / `check` / `sent` / `query` / `status` (agents/rules/api.md): the lines it
 * spans, from its first word to its closing bracket. A word inside a text or a comment is no check.
 */
const ANSWER_CHECK = /(?<![.\w$])(?:answerTo|answersTo)\s*\(|(?<![.\w$])answerToOn\([^()]*\)\s*\(/;

function checksIn(source, starts, fromLine, toLine) {
  const code = blankTexts(source, { dropComments: true }).split("\n");
  const raw = source.split("\n");
  const anyCheck = new RegExp(`${CHECK_CALL.source}|${ANSWER_CHECK.source}`, "g");
  const checks = [];
  for (let line = fromLine; line <= toLine; line += 1) {
    const inCode = [...(code[line - 1] ?? "").matchAll(anyCheck)].length;
    if (!inCode) continue;
    // The code's checks are the line's last ones: a text holding "expect(" comes before them on a line, if at all.
    for (const match of [...(raw[line - 1] ?? "").matchAll(anyCheck)].slice(-inCode)) {
      let end = endOf(source, starts[line - 1] + match.index + match[0].length - 1);
      for (;;) {
        const chained = /^\s*\.\s*(?:not|resolves|rejects|\w+)\s*(\()?/.exec(source.slice(end + 1));
        if (!chained) break;
        end = chained[1] ? endOf(source, end + chained[0].length) : end + chained[0].length;
      }
      checks.push({ line, endLine: lineAt(starts, end) });
    }
  }
  return checks;
}

/** One spec's entry of the test list (contracts.md §Test list) from its text. */
function fileEntry(file, text) {
  const source = text.replace(/\r\n/g, "\n");
  const starts = lineStarts(source);
  const lines = source.split("\n");
  const place = placeOf(file);
  const tests = testsOf(source, { declared: true }).map(({ title, options, inherited, tags, line, start, callee, declaredAs }) => {
    const endLine = lineAt(starts, endOf(source, start + callee.length));
    const own = locksOf(`${inherited}\n${options}`);
    return {
      title: unescaped(title),
      line: line + 1,
      // The runner's column: its call's bracket, `test(` — or, for `test.skip(` / `test.fixme(`, the word after the dot —
      // a `file:line:column` it reads the same.
      column: start + (declaredAs ? "test.".length : "test".length) - starts[line] + 1,
      endLine,
      tags: [...tags],
      describeTags: [...tagsOf(inherited)],
      cases: casesOf(options),
      scenario: scenarioOf(title) || null,
      role: roleAt(lines, line) ?? null,
      locks: [...own],
      quarantineReason: quarantineReasonOf(lines, line, tags),
      visualCheckpoint: isVisualCheckpoint(file, tags),
      dynamicTitle: title.includes("${"),
      declaredAs,
      steps: stepsIn(source, starts, start, starts[endLine] ?? source.length),
      checks: checksIn(source, starts, line + 1, endLine),
    };
  });
  return { file, ...place, caseFolder: caseFolderOf(source), imports: [...new Set(importsIn(source, file))], tests };
}

/**
 * The test list (scripts/pack/contracts.md §Test list): every spec under tests/, or the `files` named (paths from the
 * test home or absolute), or the texts given in `sources` ({ "<file>": "<its text>" } — a file at another revision).
 */
export function listTests({ files, sources } = {}) {
  const given = sources ? Object.keys(sources) : files ?? listFiles(path.join(ROOT, "tests"), (file) => SPEC.test(file));
  const entries = [...new Set(given.map(fromRoot))]
    .filter((file) => SPEC.test(file))
    .sort()
    .map((file) => fileEntry(file, sources?.[file] ?? sources?.[Object.keys(sources).find((name) => fromRoot(name) === file)] ?? fs.readFileSync(path.join(ROOT, file), "utf8")));
  return { version: 1, language, files: entries };
}

/** `npm run test:list` without --json: the runner's own list, as before (exit status passed on). */
export function printRunnerList(args = []) {
  const cli = path.join(ROOT, "node_modules", "@playwright", "test", "cli.js");
  return spawnSync(process.execPath, [cli, "test", "--list", "--reporter=list", "--pass-with-no-tests", ...args], { cwd: ROOT, stdio: "inherit" }).status ?? 1;
}

/**
 * Where specs and support code live: the folders of the pack's source, a layer's file suffix, the template's smoke files
 * (the stand's, then the accounts' — auth:sign-in runs that one), the
 * kinds of support code split by app, a spec's file, and a file name's feature or journey as its folders spell it.
 */
export const sourceDirs = ["tests", "src"];
const specSuffix = (layer) => `.${layer}.spec.ts`;
export const layout = {
  specSuffix,
  smokeFiles: ["stand.smoke.spec.ts", "sign-in.smoke.spec.ts"],
  signInFile: "sign-in.smoke.spec.ts",
  supportKinds: PER_APP_KINDS,
  isSpec: (file) => SPEC.test(file),
  nameOf: (stem) => stem,
  stemOf: (fileName, layer) => (fileName.endsWith(specSuffix(layer)) ? fileName.slice(0, -specSuffix(layer).length) : fileName),
};

/** npm run help in TypeScript's words where a row is the language's own (scripts/agent/help.mjs). */
export const helpRows = {
  "test:feature": { args: "-- <feature folder> [Playwright options]" },
  "qa:gate": { what: "the conventions, then tsc — after every change, before every commit; each finding says how to fix it" },
  typecheck: { what: "tsc only — the second half of the gate" },
  "api:types": { what: "the app's answer types from its contract → src/api/clients/<app>/contract.client.ts" },
  "browsers:install · browsers:install:all": { what: "Chromium · every browser" },
};

/** The pack's source files by kind, for its gate rules (ts/files.mjs). */
export const sourceGroups = () => collectFiles();

export default {
  language,
  sourceDirs,
  layout,
  sourceGroups,
  listTests,
  printRunnerList,
  gateRules,
  rulesSaid,
  helpRows,
  // Runs (ts/run.mjs): a selection said to Playwright, its list of the last failures, the browsers, tsc, the data sweep, stand:find.
  argsOf,
  runTests,
  lastFailed,
  dropFromLastFailed,
  ensureBrowsers,
  installBrowsers,
  typecheck,
  dataSweep,
  standFind,
  // Hooks (ts/hooks.mjs): spec:draft, app:add and api:types written as TypeScript.
  draftSpec,
  addApp,
  apiTypes,
  // A look at a page (ts/look.mjs): probe and screen:requests through Node Playwright.
  lookAt,
  // can-fail:pick (ts/spoil.mjs): a check's expectation, an expected-value line, a check line spoiled.
  expectationOf,
  statesExpected,
  spoilOf,
};
