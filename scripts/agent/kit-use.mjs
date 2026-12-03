/**
 * Switches the test language of a test home that has no tests of its own yet — `npm run kit:use -- <language>`
 * (package.json `"kit": { "language": … }`, scripts/pack/contracts.md). Refuses while the home holds a test the kit
 * did not bring (switching a home with tests is a rewrite). Takes away the active pack's files its manifest lists
 * (scripts/pack/<language>.files — each only when it is as the kit has it; a changed one stays and is named) and its
 * package entries, copies the new pack's files (the kit's packs/<language>/X to X — never over a changed file: the
 * kit's goes beside it as X.kit-new), records the language and writes the agents' copies again.
 *
 *   npm run kit:use -- python            the kit's files from its git at the commit this home came from
 *   npm run kit:use -- python --from <kit checkout>     from a checkout of the kit (the installer passes its own)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { activeLanguage, loadPack } from "../pack/index.mjs";

const ROOT = process.cwd();
const REPO = "https://github.com/Avngrss/playwright-ai-workflow-kit.git";
const LANGUAGES = ["ts", "python"];
// A pack's files that stay in the kit: its CI templates (the installer writes CI) and its notes.
const KIT_ONLY = [/^ci\//, /^README\.md$/];

const stop = (message, code = 1) => {
  console.error(`kit:use: ${message}`);
  process.exit(code);
};
const posix = (file) => file.split(path.sep).join("/");
const same = (a, b) => a !== undefined && b !== undefined && Buffer.from(a).toString("utf8").replace(/\r\n/g, "\n") === Buffer.from(b).toString("utf8").replace(/\r\n/g, "\n");
const readIn = (root, file) => (fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile() ? fs.readFileSync(path.join(root, file)) : undefined);

/** Files under a folder, from `root`, with forward slashes. */
function filesUnder(root, dir) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return [];
  if (fs.statSync(full).isFile()) return [posix(dir)];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((entry) => filesUnder(root, path.join(dir, entry.name)));
}

/** A pack's manifest (scripts/pack/<language>.files): { paths, devDependencies, overrides }. */
export function manifestOf(text = "") {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  const named = (key) => lines.filter((line) => line.startsWith(`${key}:`)).map((line) => line.slice(key.length + 1).trim());
  return { paths: lines.filter((line) => !/^[a-zA-Z]+:/.test(line)), devDependencies: named("devDependency"), overrides: named("override") };
}

/** A manifest's package entry without its version: `pyright@1.1.414` → `pyright`, `@scope/x@1` → `@scope/x`. */
const packageName = (entry) => entry.replace(/(?<=.)@[^@/]*$/, "");

/** Where the kit's files come from: --from <checkout>, a kit checkout this home is, or the kit's git at this home's commit. */
function kitFiles(from) {
  if (from) return { root: path.resolve(from), done() {} };
  if (fs.existsSync(path.join(ROOT, "packs"))) return { root: ROOT, done() {} };
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).playwrightAiKit;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "playwright-ai-kit-use-"));
  const done = () => fs.rmSync(root, { recursive: true, force: true });
  const git = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8" }).status === 0;
  const commit = typeof record === "object" ? record.commit : undefined;
  if (commit && git(["init", "--quiet"]) && git(["fetch", "--quiet", "--depth", "1", REPO, commit]) && git(["checkout", "--quiet", "FETCH_HEAD"])) return { root, done };
  done();
  return stop(`could not fetch the kit's files (${REPO}${commit ? ` at ${commit.slice(0, 7)}` : ""}) — run it with --from <a checkout of the kit>`);
}

async function main(argv) {
  const at = argv.indexOf("--from");
  const from = at === -1 ? undefined : argv[at + 1];
  const language = argv.find((arg, index) => !arg.startsWith("--") && (at === -1 || index !== at + 1));
  if (!LANGUAGES.includes(language)) stop(`which language? npm run kit:use -- <${LANGUAGES.join("|")}>`, 2);
  const current = activeLanguage(ROOT);
  if (current === language) return console.log(`kit:use: this test home is ${language} already — nothing to do.`);
  if (language === "ts") stop("back to TypeScript: install the kit again into a fresh folder (the TypeScript pack lives at the kit's root)");

  // A test the kit did not bring: the home has tests, and a switch would leave them behind.
  const pack = await loadPack(ROOT);
  const own = manifestOf(readIn(ROOT, `scripts/pack/${current}.files`)?.toString("utf8"));
  const ownFiles = new Set(own.paths.flatMap((entry) => filesUnder(ROOT, entry)));
  const written = pack.listTests().files.filter((entry) => entry.tests.length && !ownFiles.has(entry.file));
  if (written.length) stop(`this test home has tests (${written.slice(0, 3).map(({ file }) => file).join(", ")}${written.length > 3 ? ", …" : ""}) — switching a home with tests is a rewrite; start a new home with --language ${language}`);

  const kit = kitFiles(from);
  const packRoot = path.join(kit.root, "packs", language);
  if (!fs.existsSync(packRoot)) {
    kit.done();
    stop(`the kit has no ${language} pack (packs/${language}/)`);
  }
  // The active pack's files: gone when they are as the kit has them, named when changed.
  const kept = [];
  let removed = 0;
  for (const file of ownFiles) {
    if (same(readIn(ROOT, file), readIn(kit.root, file))) {
      fs.rmSync(path.join(ROOT, file));
      removed += 1;
    } else kept.push(file);
  }
  for (const entry of own.paths.filter((each) => each.endsWith("/"))) {
    const dir = path.join(ROOT, entry);
    if (fs.existsSync(dir) && !filesUnder(ROOT, entry).length) fs.rmSync(dir, { recursive: true, force: true });
  }
  // The new pack's files at the home's root.
  const beside = [];
  let added = 0;
  for (const file of filesUnder(packRoot, ".").map((each) => each.replace(/^\.\//, ""))) {
    if (KIT_ONLY.some((pattern) => pattern.test(file))) continue;
    const content = fs.readFileSync(path.join(packRoot, file));
    const mine = readIn(ROOT, file);
    if (same(mine, content)) continue;
    const target = mine === undefined ? file : `${file}.kit-new`;
    fs.mkdirSync(path.dirname(path.join(ROOT, target)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, target), content);
    if (mine === undefined) added += 1;
    else beside.push(target);
  }
  kit.done();
  // package.json: the language, and the active pack's packages gone.
  const pkgFile = path.join(ROOT, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  for (const name of own.devDependencies) delete pkg.devDependencies?.[packageName(name)];
  for (const name of own.overrides) delete pkg.overrides?.[name];
  // The new pack's own packages (`devDependency: <name>@<version>`), for example the Python pack's pyright.
  const theirs = manifestOf(readIn(ROOT, `scripts/pack/${language}.files`)?.toString("utf8"));
  for (const entry of theirs.devDependencies) {
    const name = packageName(entry);
    if (name !== entry) pkg.devDependencies = { ...(pkg.devDependencies ?? {}), [name]: entry.slice(name.length + 1) };
  }
  pkg.kit = { ...(pkg.kit ?? {}), language };
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  // What the language makes on its own and git never keeps (Python: its venv, bytecode and caches).
  const ignored = { python: [".venv/", "__pycache__/", ".pytest_cache/"] }[language] ?? [];
  const ignoreFile = path.join(ROOT, ".gitignore");
  const have = fs.existsSync(ignoreFile) ? fs.readFileSync(ignoreFile, "utf8").split(/\r?\n/).map((line) => line.trim()) : [];
  const missing = ignored.filter((line) => !have.includes(line));
  if (missing.length) fs.appendFileSync(ignoreFile, `\n# The ${language} pack\n${missing.join("\n")}\n`);
  const sync = spawnSync(process.execPath, [path.join("scripts", "agent", "agents-sync.mjs")], { cwd: ROOT, encoding: "utf8" });

  console.log(`kit:use — this test home is ${language} now: ${removed} file(s) of the ${current} pack taken away, ${added} of the ${language} pack added.`);
  for (const file of kept) console.log(`! ${file} — yours, changed: left as it is (it belongs to the ${current} pack)`);
  for (const file of beside) console.log(`! ${file} — the ${language} pack's version beside yours`);
  console.log(sync.status === 0 ? "✓ the agents' copies written again" : `! npm run agents:sync failed: ${sync.stderr || sync.stdout}`);
  if (language === "python") console.log("Next: npm install — it builds .venv from pyproject.toml (uv when it is on PATH, else venv + pip) and installs Chromium; Python 3.11+ is needed.");
}

await main(process.argv.slice(2));
