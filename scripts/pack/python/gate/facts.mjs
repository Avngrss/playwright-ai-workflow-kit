import path from "node:path";
import { core } from "../core.mjs";
import { collectFiles } from "../files.mjs";
import { readFacts } from "../reader.mjs";

const { ROOT, read } = await core("gate/context.mjs");

/**
 * What the Python pack's gate rules read: each source file's facts from read_source.py (its "gate" part: the text
 * without comments and strings, statements, calls, functions, classes, …). The gate's test list reads every source
 * file in the same call (python.mjs listTests), so the rules find them read; a file read alone is read here.
 */

const posix = (file) => path.relative(ROOT, file).split(path.sep).join("/");
const textOf = (file) => read(file).replace(/\r\n?/g, "\n");

/** Every Python source file of the test home (specs, src/, the conftests) as { "<file from the home>": "<text>" }. */
export function sourceTexts() {
  const { testCode, conftests } = collectFiles();
  return Object.fromEntries([...testCode, ...conftests].map((file) => [posix(file), textOf(file)]));
}

let all;
/** A file's facts — its gate part and the rest (tests, comments, imports, assignments). */
export function factsOf(file) {
  all ??= readFacts(sourceTexts(), ROOT, { gate: true });
  const key = posix(file);
  if (all[key]) return all[key];
  return readFacts({ [key]: textOf(file) }, ROOT, { gate: true })[key];
}

/** A file's gate facts (read_source.py `gate_facts`). */
export const gateOf = (file) => factsOf(file).gate;

/** The tests a spec runs — its @test functions and plain test_… ones, those declared switched off (@test.skip / @test.fixme) left out, as the gate's test list does. */
export const runTestsOf = (file) => factsOf(file).tests.filter((test) => test.collected !== false && !test.decorators.some((each) => /^test\.(skip|fixme)$/.test(each.name ?? "")));

/** A test's title as its decorator spells it (the def's name for a plain test_…). */
export function titleOf(test) {
  const own = test.decorators.find((each) => /^test(?:\.(?:skip|fixme))?$/.test(each.name ?? ""));
  if (!own) return test.name;
  const title = own.args[0] ?? own.kwargs.title;
  return typeof title?.value === "string" ? title.value : (title?.written ?? "");
}

/** The lines of a text, 1-based: `lines[n]` is line n. */
export const linesOf = (text) => ["", ...text.split("\n")];

/** A value's texts when the source spells them: a text, or a list of texts. */
export const textsIn = (value) => (!value ? [] : (value.items ?? [value])).filter((each) => typeof each.value === "string" && !each.dynamic).map((each) => each.value);

/** The calls of a file named so (the dotted name, or its last part when `attr`). */
export const callsNamed = (file, names, { attr = false } = {}) => gateOf(file).calls.filter((call) => names.includes(attr ? call.attr : call.name));

/** The code of a test's body (comments blanked): from the line after its def to its end, as one text, with where each line starts. */
export function bodyOf(file, test, { bare = false } = {}) {
  const lines = linesOf(bare ? gateOf(file).bare : gateOf(file).code);
  const from = test.defLine + 1;
  const text = lines.slice(from, test.endLine + 1).join("\n");
  const offsetOf = (line) => lines.slice(from, line).reduce((sum, each) => sum + each.length + 1, 0);
  return { text, from, offsetOf };
}
