import fs from "node:fs";
import { core } from "../core.mjs";
import { factsOf, gateOf, linesOf } from "./facts.mjs";
import { workingStatements } from "./models.mjs";

const { at, inProgress, read } = await core("gate/context.mjs");

/**
 * Warnings, never failures: smells a reviewer weighs (agents/rules/code.md, specs.md). The readability and structure
 * ones look only at what is being written now — committed tests are not reworked for a later rule. The TypeScript
 * pack's advice (scripts/pack/ts/gate/advice.mjs) on Python statements, pyproject.toml for tsconfig.json and
 * playwright.config.ts.
 */

const TEST_LINES_GUIDE = 25;
const SPEC_LINES_GUIDE = 250;
const CLIENT_LINES_GUIDE = 200;
const CLIENT_REQUEST_LINES_GUIDE = 100;
// What sends a request: the API context's calls (and fetch), or an answer path (answer_path) the page's request takes.
const SENDS = new Set(["get", "post", "put", "patch", "delete", "head", "fetch", "answer_path"]);

function adviseCodeWeight(files, report) {
  for (const spec of [...files.ui, ...files.api, ...files.smoke]) {
    const statements = workingStatements(spec);
    if (statements.length > SPEC_LINES_GUIDE) report.warn(spec, `${statements.length} statements (guide ≤ ${SPEC_LINES_GUIDE}) — look for repeated calls and cleanup blocks`);
    for (const test of factsOf(spec).tests) {
      const size = statements.filter(({ line }) => line > test.defLine && line <= test.endLine).length;
      if (size > TEST_LINES_GUIDE) report.warn(spec, `the test at line ${test.line} has ~${size} statements (guide ≤ ${TEST_LINES_GUIDE})`);
    }
    if (statements.some(({ kind, finally: closing }) => /^Try/.test(kind) && closing)) report.warn(spec, "try/finally in a spec — register created data with cleanup.undo(…) instead");
  }

  // An app's contract types (npm run api:types) are written from its contract, never by hand: their comments are the contract's examples.
  for (const file of [...files.ui, ...files.api, ...files.smoke, ...files.support].filter((each) => !/[\\/]contract\.py$/.test(each))) {
    const notes = [...factsOf(file).comments.map(({ text }) => text), ...gateOf(file).docstrings.map(({ text }) => text)];
    if (notes.some((text) => /\b20\d\d-\d\d-\d\d\b/.test(text))) report.warn(file, "a comment carries a date — history belongs in the plan's change log");
  }

  // A client is the requests of one API area and the types of their bodies — nothing else (agents/rules/code.md).
  for (const client of files.clients.filter((each) => !/[\\/](contract|__init__)\.py$/.test(each))) {
    const facts = gateOf(client);
    const types = facts.classes.filter(({ model }) => model);
    const inType = ({ line }) => types.some((type) => line >= type.line && line <= type.endLine);
    const requestLines = workingStatements(client).filter((statement) => !inType(statement)).length;
    if (requestLines > CLIENT_REQUEST_LINES_GUIDE) {
      report.warn(client, `${requestLines} statements of requests, response types aside (guide ≤ ${CLIENT_REQUEST_LINES_GUIDE}) — one client per API area (e.g. projects, reports), each with its own response types`);
    }
    // Its functions and its client classes' public methods; a response model's members are its types.
    const noRequest = facts.functions
      .filter(({ name, cls, fnDepth }) => fnDepth === 0 && !name.startsWith("_") && (!cls || !types.some((type) => type.name === cls)))
      .filter(({ calls }) => !calls.some((name) => SENDS.has(name)))
      .map(({ name }) => name);
    if (noRequest.length) {
      report.warn(client, `${noRequest.join(", ")} send no request — a client holds requests only: periods and test values → data/generators|datasets/<app>/, how the screen shows a value → assertions/<app>/, lookups on the stand → setup/<app>/`);
    }
  }

  // An app's setup file holds one subject (agents/rules/data-and-fixtures.md): the stand items its tests need, one prepared object's upkeep.
  for (const file of files.support.filter((support) => /[\\/]src[\\/]setup[\\/](?!auth[\\/])[^\\/]+[\\/][^\\/]+\.py$/.test(support))) {
    const size = workingStatements(file).length;
    if (size > CLIENT_LINES_GUIDE) report.warn(file, `${size} statements (guide ≤ ${CLIENT_LINES_GUIDE}) — one subject per setup file (the stand items the tests need; one prepared object's upkeep)`);
  }

  // Product code nobody uses (pages, clients, builders). The template's own toolbox (fixtures, setup, reporting,
  // assertions/shared, data/sweeps.py and data/baseline.py), the generated contract and type aliases are not checked.
  const productCode = /[\\/]src[\\/](pages|components|api[\\/]clients|data)[\\/]/;
  const toolbox = /[\\/]src[\\/](data[\\/](sweeps|baseline)|api[\\/]clients[\\/][^\\/]+[\\/]contract)\.py$|[\\/]__init__\.py$/;
  const sources = [...files.testCode, ...files.conftests].map((file) => ({ file, text: gateOf(file).code }));
  for (const { file } of sources.filter(({ file }) => productCode.test(file) && !toolbox.test(file))) {
    for (const { name, typeLike } of gateOf(file).moduleNames) {
      if (name.startsWith("_") || typeLike) continue;
      const used = sources.some((other) => other.file !== file && new RegExp(`\\b${name}\\b`).test(other.text));
      if (!used) report.warn(file, `module-level '${name}' is not used anywhere — delete it until a test needs it`);
    }
  }
}

function adviseReadability(files, report) {
  const changed = inProgress();
  for (const spec of files.specs.filter((file) => !changed || changed.has(file))) {
    const facts = gateOf(spec);
    // A check without a name reads in the report as "expect(locator)…" / "assert …" (agents/rules/specs.md).
    const unnamed =
      facts.calls.filter(({ name, args, kwargs }) => name === "expect" && args < 2 && !kwargs.message).length + facts.statements.filter(({ kind, msg }) => kind === "Assert" && !msg).length;
    if (unnamed > 0) report.warn(spec, `${unnamed} check(s) without a name — expect(x, "<what the user sees>") / assert x == y, "<what the user sees>", agents/rules/specs.md`);

    const longestComment = linesOf(read(spec).replace(/\r\n?/g, "\n")).reduce(
      (state, line) => {
        const run = /^\s*#/.test(line) ? state.run + 1 : 0;
        return { run, longest: Math.max(state.longest, run) };
      },
      { run: 0, longest: 0 },
    ).longest;
    if (longestComment > 2) report.warn(spec, `a ${longestComment}-line comment — keep the "why" to 1–2 lines, findings go to the plan's change log`);
  }
}

function adviseStructure(files, report) {
  // agents/rules/code.md: hand-rolled lookups and app addresses built in a spec (copied lines: repeats.mjs).
  const changed = inProgress();
  for (const spec of files.specs.filter((file) => !changed || changed.has(file))) {
    const facts = gateOf(spec);
    if (facts.calls.some(({ name, args, kwargs }) => name === "next" && args < 2 && !kwargs.default)) report.warn(spec, 'a lookup with "next(…)" without a default — use the helper that fails with a readable message');
    if (facts.code.split("\n").some((line) => /\.(open\w*|goto)\(\s*[fFrR]?["'][^"']*[?&][^"']*=/.test(line))) {
      report.warn(spec, "an app address with a query is built in the spec — give the Page Object a typed open(…) that owns the format");
    }
  }
}

// The files a project tunes (pyproject.toml) are not brought in with the template's fixes — a test home made before a
// fix gets its one line from here (allurerc.mjs: scripts/gate/advice.mjs).
function adviseTunedFiles(files, report) {
  const pyproject = at("pyproject.toml");
  if (!fs.existsSync(pyproject)) return;
  const text = read(pyproject).replace(/\r\n?/g, "\n");
  const section = (name) => new RegExp(`^\\[${name.replace(/[.[\]]/g, "\\$&")}\\]\\s*$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
  const pyright = section("tool.pyright");
  if (!/^\s*reportUnusedImport\s*=\s*"error"/m.test(pyright) || !/^\s*reportUnusedVariable\s*=\s*"error"/m.test(pyright)) {
    report.warn(pyproject, 'an unused import or variable passes the type check — add reportUnusedImport = "error" and reportUnusedVariable = "error" to [tool.pyright]');
  }
  if (/--aqa-retries[= ]["']?0\b|--reruns[= ]["']?0\b/.test(section("tool.pytest.ini_options"))) {
    report.warn(pyproject, "a failed test is not retried locally — drop --aqa-retries=0 from [tool.pytest.ini_options] addopts: the plugin retries once here, twice in CI (a pass on the retry is reported unstable, not red)");
  }
}

export const packAdviceRules = [adviseCodeWeight, adviseReadability, adviseStructure, adviseTunedFiles];
