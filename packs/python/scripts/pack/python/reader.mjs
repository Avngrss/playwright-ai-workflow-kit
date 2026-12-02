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

/** The facts of each file ({ "<file>": "<text>" } → { "<file>": facts }), read in one Python call. */
export function readFacts(texts, root = process.cwd()) {
  if (!Object.keys(texts).length) return {};
  const python = pythonCommand(root);
  if (!python) throw new Error(NO_PYTHON);
  const [command, ...args] = python;
  const done = spawnSync(command, [...args, "-I", READER], { input: JSON.stringify({ files: texts }), encoding: "utf8", maxBuffer: 512 * 1024 * 1024, windowsHide: true });
  if (done.status !== 0) throw new Error(`the Python pack could not read the specs (${path.basename(READER)}): ${(done.stderr || done.error?.message || "").trim()}`);
  return JSON.parse(done.stdout);
}
