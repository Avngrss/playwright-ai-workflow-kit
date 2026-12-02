/**
 * The active language pack: package.json `"kit": { "language": "ts" }` names it (missing = ts), and its module is
 * scripts/pack/<language>.mjs. Core asks the pack what only the test language knows (scripts/pack/contracts.md) and
 * reads the two JSON contracts it gives back: the test list and the run summary.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The language package.json names — `ts` when it names none or cannot be read. */
export function activeLanguage(root = process.cwd()) {
  try {
    const language = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).kit?.language;
    return typeof language === "string" && language ? language : "ts";
  } catch {
    return "ts";
  }
}

/**
 * The folder of the active pack's own files, from the test home: scripts/pack/<language>/ — its agent texts
 * (agents/, merged into the agents' copies by scripts/agent/agents-sync.mjs) among them. Read without loading the pack,
 * so a pack that fails to load never stops what only needs its files.
 */
export const packDir = (root = process.cwd()) => `scripts/pack/${activeLanguage(root)}`;

/** The active pack's module (its default export). */
export async function loadPack(root = process.cwd()) {
  const language = activeLanguage(root);
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), `${language}.mjs`);
  if (!/^[a-z0-9-]+$/.test(language) || !fs.existsSync(file)) throw new Error(`package.json kit.language is "${language}" — no pack scripts/pack/${language}.mjs`);
  return (await import(pathToFileURL(file).href)).default;
}
