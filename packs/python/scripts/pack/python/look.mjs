/**
 * A look at a page for `npm run probe` and `npm run screen:requests` (scripts/pack/contracts.md §A look at a page):
 * python/look_page.py run with the test home's .venv (its Python Playwright — a Python home needs no Node Playwright),
 * the request as JSON on its stdin, the result as one JSON line on its stdout.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { venvPython } from "./run.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "look_page.py");

export async function lookAt(request) {
  if (!fs.existsSync(venvPython())) return { ok: false, error: "no .venv in this test home — npm install builds it" };
  const run = spawnSync(venvPython(), [SCRIPT], {
    cwd: process.cwd(),
    input: JSON.stringify(request),
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" },
  });
  const last = (run.stdout ?? "").trim().split("\n").at(-1);
  try {
    return JSON.parse(last);
  } catch {
    return { ok: false, error: `${path.basename(SCRIPT)} gave no result — ${`${run.stderr ?? ""}`.trim().split("\n").at(-1) || `exit ${run.status}`}` };
  }
}
