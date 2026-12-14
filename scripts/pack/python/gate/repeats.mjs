import { core } from "../core.mjs";
import { appOfPath } from "../files.mjs";
import { gateOf } from "./facts.mjs";

const { inProgress, registeredPlatforms, rel } = await core("gate/context.mjs");

/**
 * The same code twice (agents/rules/code.md "No repeats"), checked for what is being written now against the whole
 * suite: two statements copied within a file, between files of one app or out of shared code; the same code in two
 * apps. (A scenario automated by two tests is read from the test list: scripts/gate/repeats.mjs.) The TypeScript
 * pack's rule (scripts/pack/ts/gate/repeats.mjs) on the statements Python's ast gives, each on one line.
 */

// Statements that look alike without being copied: imports, decorators, a test's skeleton and its look-alike checks,
// a name for a part (`dialog = page.dialog`), declared fields and types, and the parts a Page Object composes
// (`self.sidebar = Sidebar(page)` — every page reaches the app-wide parts the same way).
const IDIOM = [
  /^(import |from \S+ import )/,
  /^@/,
  /^(async )?def test_/,
  /^(async )?with step\(/,
  /^(expect|poll)\(/,
  /^assert\b/,
  /^\w+ = [\w.]+$/,
  /^[\w.]+\s*:\s*[^=]+$/,
  /^(def __init__\(|super\(\)\.__init__\()/,
  /^self\.\w+ = [A-Z]\w*\(/,
  /^(pass|return|return None|\.\.\.|yield)$/,
];
const substantial = (line) => line.length >= 25 && !IDIOM.some((pattern) => pattern.test(line));

// Across apps, a short block made only of the kit's own calls is the kit's idiom, not a copy: a Page Object's
// prescribed opening (`self.page.goto("./")`, `app_ready(self.page)`, agents/rules/ui.md §Opening a page) or ≤ 3
// statements each calling a helper the shared code defines. No app can share it with another without importing across apps.
const KIT_IDIOM_LINES = 3;
const NAVIGATION = /^(?:self\.)?page\.(?:goto|reload)\(.*\)$/;
const KIT_CALL = /^(?:return )?([A-Za-z_]\w*)\(.*\)$/;
// The method around them (`def open(self) -> None:`) — every Page Object declares its own.
const SIGNATURE = /^(?:async )?def \w+\([^)]*\)(?:\s*->\s*[^:]+)?:$/;

/** The names the kit's shared code defines at its top level — what an app's code calls without owning. */
function kitHelpers(files, apps) {
  const names = new Set();
  for (const file of files.support.filter((each) => !appOfPath(each, apps))) {
    for (const { name, kind } of gateOf(file).moduleNames) if (kind === "def" && !name.startsWith("_")) names.add(name);
  }
  return names;
}

const isKitIdiom = (statements, helpers) => {
  const calls = statements.filter((text, index) => !(index === 0 && SIGNATURE.test(text)));
  return calls.length > 0 && statements.length <= KIT_IDIOM_LINES && calls.every((text) => NAVIGATION.test(text) || helpers.has(KIT_CALL.exec(text)?.[1]));
};

const isSpec = (file) => /_test\.py$/.test(file);

/**
 * The suite's own code — what authors write: specs, an app's code, components, data no app owns — not the kit's shared
 * mechanism, the sweep list, nor an app's generated contract (npm run api:types): its models share fields by nature,
 * and the clients' models are typed as it types them (agents/rules/api.md).
 */
const GENERATED = /[\\/]src[\\/]api[\\/]clients[\\/][^\\/]+[\\/]contract\.py$/;
function ownCode(files, apps) {
  const written = (file) => isSpec(file) || Boolean(appOfPath(file, apps)) || /[\\/]src[\\/](components|data[\\/](generators|datasets)[\\/]shared)[\\/]/.test(file);
  return [...files.specs, ...files.support].filter((file) => rel(file) !== "src/data/sweeps.py" && !GENERATED.test(file) && written(file));
}

/** Where the repeat goes instead, by the kind of file it was found in. */
function homeFor(file) {
  if (isSpec(file)) return "one thing in its home, never copied: what tests stand on is a fixture of the app, the same steps one method of the Page Object";
  if (/[\\/]src[\\/](pages|components)[\\/]/.test(file)) return "one thing in its home, never copied: a block on 2+ pages is one component (agents/rules/ui.md)";
  return "one thing in its home, never copied";
}

function checkCopiedLines(files, report) {
  const apps = registeredPlatforms();
  const code = ownCode(files, apps);
  const [changedTests, changedCode] = [inProgress("tests"), inProgress("src")];
  const isNew = (file) => !changedTests || !changedCode || changedTests.has(file) || changedCode.has(file);
  // The app a file belongs to; shared code has none (null); a test home with no app listed yet is one app ("").
  const ownerOf = (file) => (apps.length ? (appOfPath(file, apps) ?? null) : "");

  const seen = new Map();
  for (const file of code) {
    const statements = gateOf(file).statements;
    for (let index = 0; index + 1 < statements.length; index += 1) {
      const [first, second] = [statements[index], statements[index + 1]];
      if (!substantial(first.text) || !substantial(second.text)) continue;
      const block = `${first.text}\n${second.text}`;
      seen.set(block, [...(seen.get(block) ?? []), { file, line: first.line }]);
    }
  }

  const hits = [];
  const where = (places) => [...new Set(places.map(({ file, line }) => `${rel(file)}:${line}`))].slice(0, 3).join(", ");
  for (const [block, places] of seen) {
    if (places.length < 2 || !places.some(({ file }) => isNew(file))) continue;
    const quote = `"${block.split("\n")[0].slice(0, 80)}…"`;
    const inFiles = [...new Set(places.map(({ file }) => file))];
    if (inFiles.length === 1) {
      report.fail(inFiles[0], `the same two lines at lines ${places.map(({ line }) => line).join(", ")} — ${quote}: one thing in its home, never copied (agents/rules/code.md "No repeats")`);
      continue;
    }
    const byOwner = new Map();
    for (const place of places) byOwner.set(ownerOf(place.file), [...(byOwner.get(ownerOf(place.file)) ?? []), place]);
    const shared = byOwner.get(null) ?? [];
    for (const [owner, own] of byOwner) {
      const group = owner === null ? own : [...own, ...shared];
      if (new Set(group.map(({ file }) => file)).size < 2) continue;
      for (const place of own.filter(({ file }) => isNew(file))) {
        hits.push({ kind: "copy", ...place, others: group.filter(({ file }) => file !== place.file), quote });
      }
    }
    const appsWithIt = [...byOwner.keys()].filter(Boolean);
    if (appsWithIt.length < 2 || shared.length) continue;
    const sharedHome = places.some(({ file }) => /[\\/]src[\\/](data|assertions|setup)[\\/]/.test(file));
    for (const place of places.filter(({ file }) => isNew(file))) {
      hits.push({ kind: sharedHome ? "apps" : "apps-weigh", ...place, others: places.filter(({ file }) => file !== place.file), apps: appsWithIt, quote, statements: block.split("\n") });
    }
  }

  const runOf = (hit) => `${hit.kind}|${hit.file}|${[...new Set(hit.others.map(({ file }) => file))].sort().join(",")}`;
  const runs = new Map();
  // A copied block of several statements is several overlapping pairs — one run while each pair starts on the next statement.
  const nextLine = new Map(code.map((file) => [file, gateOf(file).statements.map(({ line }) => line)]));
  const follows = (file, last, line) => {
    const lines = nextLine.get(file) ?? [];
    return line <= last || lines[lines.indexOf(last) + 1] === line;
  };
  for (const hit of hits.sort((a, b) => a.line - b.line)) {
    const open = runs.get(runOf(hit))?.at(-1);
    if (open && follows(hit.file, open.last, hit.line)) {
      open.last = hit.line;
      open.statements?.push(hit.statements[1]);
    } else runs.set(runOf(hit), [...(runs.get(runOf(hit)) ?? []), { ...hit, last: hit.line, statements: hit.statements && [...hit.statements] }]);
  }
  let helpers;
  for (const hit of [...runs.values()].flat()) {
    if (hit.kind !== "copy" && isKitIdiom(hit.statements, (helpers ??= kitHelpers(files, apps)))) continue;
    const lines = gateOf(hit.file).statements.map(({ line }) => line);
    const end = lines[lines.indexOf(hit.last) + 1] ?? hit.last + 1;
    const span = `lines ${hit.line}–${end}`;
    if (hit.kind === "copy") {
      report.fail(hit.file, `${span} are the same as ${where(hit.others)} — ${hit.quote}: ${homeFor(hit.file)} (agents/rules/code.md "No repeats")`);
    } else if (hit.kind === "apps") {
      report.fail(hit.file, `${span}: the same code in ${hit.apps.join(" and ")} (${where(hit.others)}) — ${hit.quote}: what no app owns has one copy in a shared home every app imports — src/data/generators/shared/, data/datasets/shared/, assertions/shared/ (agents/rules/code.md "No repeats")`);
    } else {
      report.warn(hit.file, `${span}: the same lines in ${hit.apps.join(" and ")} (${where(hit.others)}) — ${hit.quote}: a block both apps show is one component in src/components/<library>/ when they share a design system; a check no app owns goes to assertions/shared/`);
    }
  }
}

export const packRepeatRules = [checkCopiedLines];
