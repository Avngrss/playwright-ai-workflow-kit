/**
 * The Python pack's reading of its source: one call of read_source.py (ast + tokenize) for every file at once, its
 * facts back as JSON — the pack's lister and rules judge them in Node. And the interpreter every Python step uses
 * (`pythonCommand`): AQA_PYTHON when set, else the test home's .venv, else the Python on PATH (`py -3` on Windows,
 * `python3`, `python`) — the first that runs and is 3.9 or later.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const READER = path.join(path.dirname(fileURLToPath(import.meta.url)), "read_source.py");
const MINIMUM = [3, 9];

let found;

/** The interpreter as [command, ...args], or null when no Python 3.9+ is found. */
export function pythonCommand(root = process.cwd()) {
  if (found !== undefined) return found;
  const venv = process.platform === "win32" ? path.join(root, ".venv", "Scripts", "python.exe") : path.join(root, ".venv", "bin", "python");
  const candidates = [
    ...(process.env.AQA_PYTHON ? [[process.env.AQA_PYTHON]] : []),
    ...(fs.existsSync(venv) ? [[venv]] : []),
    ...(process.platform === "win32" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]]),
  ];
  const check = `import sys; sys.exit(0 if sys.version_info >= (${MINIMUM.join(", ")}) else 1)`;
  found = candidates.find(([command, ...args]) => spawnSync(command, [...args, "-c", check], { stdio: "ignore", windowsHide: true }).status === 0) ?? null;
  return found;
}

export const NO_PYTHON = `the Python pack reads the specs with Python ${MINIMUM.join(".")} or later — none found (set AQA_PYTHON to its path, or create the test home's .venv)`;

/** pytest's defaults as the pack configures them (pyproject.toml [tool.pytest.ini_options]). */
export const COLLECT_DEFAULTS = { files: ["*_test.py"], classes: ["Test"], functions: ["test_"] };

/**
 * What pytest collects in this test home: pyproject.toml's python_files, python_classes and python_functions
 * ([tool.pytest.ini_options], a list or one space-separated text), each the pack's default when not set.
 */
export function collectRulesOf(root = process.cwd()) {
  const file = path.join(root, "pyproject.toml");
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n?/g, "\n") : "";
  const section = /^\[tool\.pytest\.ini_options\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(text)?.[1] ?? "";
  const valueOf = (key) => {
    const found = new RegExp(`^${key}\\s*=\\s*(\\[[\\s\\S]*?\\]|"[^"\\n]*"|'[^'\\n]*')`, "m").exec(section)?.[1];
    if (!found) return undefined;
    const items = found.startsWith("[") ? [...found.matchAll(/"([^"]*)"|'([^']*)'/g)].map((match) => match[1] ?? match[2]) : found.slice(1, -1).split(/\s+/);
    const given = items.filter(Boolean);
    return given.length ? given : undefined;
  };
  return Object.fromEntries(Object.entries(COLLECT_DEFAULTS).map(([kind, fallback]) => [kind, valueOf(`python_${kind}`) ?? fallback]));
}

const globRegex = (glob) => new RegExp(`^${glob.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);

/** A glob of python_files (`*_test.py`) matched to a file's name, as pytest's fnmatch does. */
export function collectsFile(file, rules = COLLECT_DEFAULTS) {
  const name = file.split(/[\\/]/).at(-1);
  return rules.files.some((glob) => globRegex(glob).test(name));
}

/** A function's or class's name matched to python_functions / python_classes as pytest does: a prefix, or a glob when it has one. */
export const collectsName = (name, options) => options.some((option) => name.startsWith(option) || (/[*?[]/.test(option) && globRegex(option).test(name)));

// Facts read in this process, by file and text: the gate's rules read what its test list already read (one call per gate run).
const read = new Map();

/**
 * The facts of each file ({ "<file>": "<text>" } → { "<file>": facts }), read in one Python call — `gate: true` adds
 * each file's gate facts (read_source.py). A file read before with the same text (and the gate's facts when asked)
 * is not read again.
 */
export function readFacts(texts, root = process.cwd(), { gate = false } = {}) {
  const known = (file) => {
    const hit = read.get(file);
    return hit && hit.text === texts[file] && (!gate || hit.facts.gate) ? hit.facts : undefined;
  };
  const missing = Object.keys(texts).filter((file) => !known(file));
  if (missing.length) {
    const python = pythonCommand(root);
    if (!python) throw new Error(NO_PYTHON);
    const [command, ...args] = python;
    const input = JSON.stringify({ files: Object.fromEntries(missing.map((file) => [file, texts[file]])), gate, collect: collectRulesOf(root) });
    const done = spawnSync(command, [...args, "-I", READER], { input, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, windowsHide: true });
    if (done.status !== 0) throw new Error(`the Python pack could not read the specs (${path.basename(READER)}): ${(done.stderr || done.error?.message || "").trim()}`);
    for (const [file, facts] of Object.entries(JSON.parse(done.stdout))) read.set(file, { text: texts[file], facts });
  }
  return Object.fromEntries(Object.keys(texts).map((file) => [file, known(file)]));
}
