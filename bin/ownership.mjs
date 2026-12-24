/**
 * Whose a file of a test home is — the kit's or the project's — for the installer and its update. A file the kit's
 * git tracks is the kit's, but for: what the kit keeps to itself (KIT_ONLY — never copied into a project), what a
 * project fills in, keeps or merges once it has it (PROJECT_FILES), and the agents' copies (`npm run agents:sync`
 * writes them from agents/). An update replaces a kit file the project never changed; a project's file — and any
 * file the kit does not track — it never replaces. The kit's language packs (packs/<language>/) are kit-only: a home
 * of that language has their files at its root (languageTree).
 */

// The kit's own: this installer and its tests, its license, the template's CI (a project gets its own from the
// installer), the language packs a home takes at its root.
export const KIT_ONLY = [/^bin\//, /^LICENSE$/, /^\.github\//, /^ci\//, /^packs\//, /^\.gitleaksignore$/];

// A project's once installed: the map, the known bugs and the .env names it fills in; the agents it chose; the
// package and .gitignore the installer merges; the README and .gitattributes a project may have of its own.
export const PROJECT_FILES = new Set(["specs/project-map.md", "specs/known-bugs.md", ".env.example", "agents/agents.json", "package.json", ".gitignore", "README.md", ".gitattributes"]);

/**
 * The kit's files that moved when it split into core and language packs: an update deletes each from a test home that
 * has it as the kit had it; one the home changed is kept, and the update names where its code lives now. The one list
 * of them.
 */
export const MOVED = {
  "scripts/gate/patterns.mjs": "scripts/pack/ts/gate/patterns.mjs",
  "scripts/gate/models.mjs": "scripts/pack/ts/gate/models.mjs",
  "scripts/gate/reading.mjs": "scripts/pack/ts/gate/reading.mjs",
  "agents/rules/ui.md": "scripts/pack/ts/agents/rules/ui.md",
  "src/reporting/report-categories.mjs": "scripts/report/report-categories.mjs",
};

// What `npm run agents:sync` writes from agents/ — written again after an update, never compared.
const COPIES = [/^\.cursor\/(rules|commands|skills)\//, /^\.claude\/(rules|commands|skills|agents)\//, /^\.mcp\.json$/, /^\.claude\/settings\.json$/, /^\.cursor\/(mcp|hooks)\.json$/];

/** "none" — never in a project · "copy" — agents:sync writes it · "project" — an update never replaces it · "kit" — an update may. */
export function ownerOf(file) {
  if (KIT_ONLY.some((pattern) => pattern.test(file))) return "none";
  if (COPIES.some((pattern) => pattern.test(file))) return "copy";
  return PROJECT_FILES.has(file) ? "project" : "kit";
}

/** A pack's manifest (scripts/pack/<language>.files — scripts/agent/kit-use.mjs reads it the same): { paths, devDependencies, overrides }. */
export function manifestOf(text = "") {
  const lines = String(text).split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  const named = (key) => lines.filter((line) => line.startsWith(`${key}:`)).map((line) => line.slice(key.length + 1).trim());
  return { paths: lines.filter((line) => !/^[a-zA-Z]+:/.test(line)), devDependencies: named("devDependency"), overrides: named("override") };
}

/** npm's lock: written by npm install from package.json, so an update never puts the kit's beside a home's. */
export const LOCK = "package-lock.json";

const inManifest = (manifest, file) => manifest.paths.some((entry) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry));

/**
 * The kit's files as a home of `language` has them ({ file: content }): the TypeScript pack's files (its manifest,
 * scripts/pack/ts.files) left out and packs/<language>/X put at X — its ci/ and README stay in the kit. The kit's
 * package-lock.json is left out too: it names the TypeScript packages, and such a home's lock is the one npm install
 * wrote from its own package.json. A TypeScript home has the kit's files as they are.
 */
export function languageTree(tree, language = "ts") {
  if (language === "ts" || !tree) return tree;
  const ts = manifestOf(tree["scripts/pack/ts.files"]);
  const out = Object.fromEntries(Object.entries(tree).filter(([file]) => !inManifest(ts, file) && file !== LOCK));
  const prefix = `packs/${language}/`;
  for (const [file, content] of Object.entries(tree)) {
    const at = file.startsWith(prefix) ? file.slice(prefix.length) : undefined;
    if (at && !/^ci\//.test(at) && at !== "README.md") out[at] = content;
  }
  return out;
}

/** A manifest's package entry without its version: `pyright@1.1.414` → `pyright`, `@scope/x@1` → `@scope/x`. */
export const packageName = (entry) => entry.replace(/(?<=.)@[^@/]*$/, "");

/**
 * A package.json as a home of `language` has it: the TypeScript pack's packages left out of another language's, that
 * pack's own (its manifest's `devDependency: <name>@<version>`, e.g. the Python pack's pyright) in — as kit:use writes them.
 */
export function languagePackage(pkg, tree, language = "ts") {
  if (language === "ts") return pkg;
  const ts = manifestOf(tree?.["scripts/pack/ts.files"]);
  const out = { ...pkg, devDependencies: { ...(pkg.devDependencies ?? {}) }, overrides: { ...(pkg.overrides ?? {}) } };
  for (const name of ts.devDependencies) delete out.devDependencies[packageName(name)];
  for (const name of ts.overrides) delete out.overrides[name];
  for (const entry of manifestOf(tree?.[`packs/${language}/scripts/pack/${language}.files`]).devDependencies) {
    const name = packageName(entry);
    if (name !== entry) out.devDependencies[name] = entry.slice(name.length + 1);
  }
  return out;
}
