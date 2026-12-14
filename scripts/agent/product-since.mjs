/**
 * What was merged into an app's product since a day — core's reader of the map's `product source:` lines (the app's
 * ```app-wide block: `<repo relative to the test home> [<folder>] [<ref>]`, its web app first, then its API and
 * services), read at the ref — never the working tree. Shared by `npm run product:changes` (before a plan changes),
 * scripts/run-tests.mjs (test:regression: the merges since the last green run, reports/product-since.json) and
 * scripts/report/what-moved.mjs (what moved under a red test).
 *
 * The last green run: state/last-green.json — `{ "<app>": "<YYYY-MM-DDTHH:MM:SS>" }` (the local time the run started; a
 * bare day is read from its start), written by a full green regression run (state/ is not committed).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** The local time a run started at, as last-green.json keeps it: `YYYY-MM-DDTHH:MM:SS`. */
export const momentOf = (date) => `${dayOf(date)}T${[date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":")}`;

/**
 * A since as git reads it: a bare day from its start (`git log --since=<day>` alone takes the day at the current clock
 * time and misses that day's earlier commits), a moment as it is.
 */
export const gitSince = (since) => (/^\d{4}-\d{2}-\d{2}$/.test(since) ? `${since} 00:00:00` : since);

/** The map's text, "" before it exists. */
const mapText = (root) => {
  const file = path.join(root, "specs", "project-map.md");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
};

/** The app's fenced block of a kind (```app-wide) as `key → values`: its own (`platform: <app>`), else the one without `platform:`. */
export function mapBlockOf(root, kind, app) {
  const blocks = [...mapText(root).matchAll(new RegExp("```" + kind + "\\n([\\s\\S]*?)```", "g"))].map(([, body]) => {
    const entries = new Map();
    for (const line of body.split("\n").map((entry) => entry.trim())) {
      const at = line.indexOf(":");
      if (!line || line.startsWith("#") || at === -1) continue;
      const key = line.slice(0, at).trim();
      entries.set(key, [...(entries.get(key) ?? []), line.slice(at + 1).trim()]);
    }
    return entries;
  });
  return blocks.find((each) => app !== undefined && each.get("platform")?.[0] === app) ?? blocks.find((each) => !each.has("platform"));
}

/**
 * The app's `product source:` lines: [{ repo (absolute), folder?, ref, name }]. `folder` "." or none is the whole
 * repo; `ref` none is the repo's default branch (`origin/HEAD`).
 */
export function productSourcesOf(root, app) {
  return (mapBlockOf(root, "app-wide", app)?.get("product source") ?? []).map((line) => {
    const [repo, folder, ref] = line.split(/\s+/);
    const at = path.resolve(root, repo);
    return { repo: at, folder: !folder || folder === "." ? undefined : folder, ref: ref ?? "origin/HEAD", name: path.basename(at) };
  });
}

const GENERIC_KEY = "[A-Z][A-Z0-9]+-\\d+";

/**
 * The tracker's ticket keys as a pattern: the project keys the map names — specs/known-bugs.md `ticket link:` with
 * its key before `{id}` (`…/browse/SHOP-{id}`), the map's §Tracker queue `project: SHOP` — else any `ABC-123`.
 */
export function ticketKeyPattern(root) {
  const known = path.join(root, "specs", "known-bugs.md");
  const link = fs.existsSync(known) ? /^- ticket link:\s*(\S+)/m.exec(fs.readFileSync(known, "utf8"))?.[1] : undefined;
  const keys = new Set([/([A-Z][A-Z0-9]+)-\{id\}/.exec(link ?? "")?.[1], ...[...mapText(root).matchAll(/\bproject:\s*([A-Z][A-Z0-9]+)\b/g)].map(([, key]) => key)].filter(Boolean));
  return keys.size ? `(?:${[...keys].join("|")})-\\d+` : GENERIC_KEY;
}

/**
 * git here never waits for a person: no username or password prompt in the terminal, no credential manager's window —
 * a remote that wants a login fails at once and its source reads "not read".
 */
export const NO_PROMPT = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
/** A fetch refused for want of a login (the prompt switched off above, or the credentials refused). */
const LOGIN_NEEDED = /terminal prompts disabled|could not read (username|password)|authentication failed|permission denied \(publickey|interactive (logon|authentication)/i;
export const LOGIN_WORDS = "the remote asks for a login and git here never prompts — sign in to it once in your own terminal";

/** git in a repo: its output, throwing on a refusal or past the timeout. */
export const gitIn = (repo, args, timeout = 60_000) =>
  execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: NO_PROMPT });

/** The ref as git reads it: `origin/HEAD` unset (a clone that never learnt its default) → origin/main, then origin/master. */
export function refOf(source) {
  for (const ref of source.ref === "origin/HEAD" ? ["origin/HEAD", "origin/main", "origin/master"] : [source.ref]) {
    try {
      gitIn(source.repo, ["rev-parse", "--verify", "-q", `${ref}^{commit}`], 20_000);
      return ref;
    } catch {
      // the next one
    }
  }
  return source.ref;
}

/** `git fetch -q origin` within the timeout: { fetched, login } — `login` when the remote refused for want of one. */
export function fetchOf(source, timeout = 30_000) {
  try {
    gitIn(source.repo, ["fetch", "-q", "origin"], timeout);
    return { fetched: true, login: false };
  } catch (error) {
    return { fetched: false, login: LOGIN_NEEDED.test(String(error.stderr ?? "")) };
  }
}

/** `git fetch -q origin` within the timeout: true when it fetched. */
export const fetchSource = (source, timeout = 30_000) => fetchOf(source, timeout).fetched;

/**
 * The product's commits since `since` (YYYY-MM-DD) in one source, grouped by the ticket keys their subjects name,
 * newest first — each with the paths it touched (relative to the source's folder). Throws when git cannot read the
 * ref. `fetch: false` reads as it is locally. Returns { sha, ref, fetched, keyed: [{ key, subject, count, latest, paths }], unkeyed }.
 */
export function mergesSince(source, since, { fetch = true, timeout = 60_000, keyPattern = GENERIC_KEY } = {}) {
  const { fetched, login } = fetch ? fetchOf(source, Math.min(timeout, 30_000)) : { fetched: false, login: false };
  // A remote that wants a login: what is local may be months old — not read, said so.
  if (login) throw new Error(LOGIN_WORDS);
  const ref = refOf(source);
  const sha = gitIn(source.repo, ["rev-parse", "--short", ref], timeout).trim();
  const log = gitIn(source.repo, ["log", ref, `--since=${gitSince(since)}`, "--format=%x1e%h %ad %s", "--date=short", "--name-only", "--", ...(source.folder ? [source.folder] : [])], timeout);
  const prefix = source.folder ? `${source.folder.replace(/\\/g, "/").replace(/\/$/, "")}/` : "";
  const keyOf = new RegExp(`\\b${keyPattern}\\b`, "g");
  const byKey = new Map();
  const unkeyed = [];
  for (const chunk of log.split("\x1e").filter((part) => part.trim())) {
    const [head, ...files] = chunk.split("\n").map((line) => line.trim());
    const [, date, subject] = /^\S+ (\S+) (.*)$/.exec(head) ?? [];
    if (!date) continue;
    const paths = files.filter(Boolean).map((file) => (file.startsWith(prefix) ? file.slice(prefix.length) : file));
    const keys = [...new Set(subject.match(keyOf) ?? [])];
    if (!keys.length) unkeyed.push({ date, subject, paths });
    for (const key of keys) {
      const entry = byKey.get(key) ?? { key, subject, count: 0, latest: date, paths: [] };
      entry.count += 1;
      entry.paths = [...new Set([...entry.paths, ...paths])];
      byKey.set(key, entry);
    }
  }
  return { sha, ref, fetched, keyed: [...byKey.values()], unkeyed };
}

/**
 * Every source of an app since a day, as one list: a ticket merged into the web app and the API both is one entry
 * with both repos. A source git cannot read is in `sources` with its `error`; the others are still read.
 * Returns { sources: [{ name, repo, folder, ref, sha?, fetched?, error? }], keyed: [{ …, repos }], unkeyed }.
 */
export function mergesOfSources(sources, since, options) {
  const read = [];
  const byKey = new Map();
  const unkeyed = [];
  for (const source of sources) {
    if (!fs.existsSync(source.repo)) {
      read.push({ ...source, error: `no repo at ${source.repo}` });
      continue;
    }
    try {
      const merges = mergesSince(source, since, options);
      read.push({ ...source, ref: merges.ref, sha: merges.sha, fetched: merges.fetched });
      for (const entry of merges.keyed) {
        const known = byKey.get(entry.key);
        if (!known) byKey.set(entry.key, { ...entry, repos: [source.name] });
        else Object.assign(known, { count: known.count + entry.count, latest: known.latest > entry.latest ? known.latest : entry.latest, paths: [...new Set([...known.paths, ...entry.paths])], repos: [...new Set([...known.repos, source.name])] });
      }
      unkeyed.push(...merges.unkeyed.map((entry) => ({ ...entry, repos: [source.name] })));
    } catch (error) {
      read.push({ ...source, error: error.code === "ETIMEDOUT" || error.signal ? "git: out of time" : `git: ${String(error.stderr || error.message).trim().split("\n")[0]}` });
    }
  }
  const keyed = [...byKey.values()].sort((a, b) => (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : 0));
  return { sources: read, keyed, unkeyed };
}

/**
 * The ticket keys a subject names: SHOP-12, the short form SHOP-12/13 (two tickets), and a merge's branch name in
 * lower case (`Merge branch 'story/shop-14-wishlist'` → SHOP-14). `keyPattern` as the map's tracker spells a key.
 */
export function ticketKeysOf(subject, keyPattern = GENERIC_KEY) {
  const keys = new Set();
  for (const [, key, more] of subject.matchAll(new RegExp(`\\b(${keyPattern})((?:/\\d+)*)`, "g"))) {
    keys.add(key);
    const prefix = key.replace(/\d+$/, "");
    for (const each of more.split("/").filter(Boolean)) keys.add(`${prefix}${each}`);
  }
  const branch = /^Merge branch '([^']+)'/.exec(subject)?.[1];
  const whole = new RegExp(`^(?:${keyPattern})$`);
  for (const [, key, number] of branch?.matchAll(/(?:^|[/_-])([a-z][a-z0-9]+)-(\d+)\b/gi) ?? []) {
    const upper = `${key.toUpperCase()}-${number}`;
    if (whole.test(upper)) keys.add(upper);
  }
  return [...keys];
}

/**
 * The stand's address of an app's web app: the `.env` name its map row gives (§Apps and services, kind `UI`), read
 * from the shell first, then .env. Undefined when the map or .env holds none.
 */
export function standAddressOf(root, slug) {
  const mapFile = path.join(root, "specs", "project-map.md");
  const map = fs.existsSync(mapFile) ? fs.readFileSync(mapFile, "utf8").replace(/\r\n/g, "\n") : "";
  const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(map)?.[1] ?? "";
  const row = section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split("|").slice(1).map((cell) => cell.trim()))
    .find(([app, , kind]) => app === slug && /^ui\b/i.test(kind ?? ""));
  const name = /`([A-Z0-9_]+)`/.exec(row?.[3] ?? "")?.[1];
  if (!name) return undefined;
  const envFile = path.join(root, ".env");
  const fromFile = fs.existsSync(envFile) ? new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*["']?([^"'\\r\\n#]*)`, "m").exec(fs.readFileSync(envFile, "utf8"))?.[1] : undefined;
  const value = (process.env[name] ?? fromFile ?? "").trim();
  return /^https?:\/\/\S+$/.test(value) ? value : undefined;
}

/**
 * When the build the stand serves was made: the newest Last-Modified of its start page's own scripts (the bundle a
 * deploy replaces), else of the page itself. Read-only, no sign-in: a start page that sends elsewhere (a sign-in
 * server) is said, never read. Returns { address, built?, from?, error? } — `built` an ISO time.
 */
export async function standBuild(address, { timeout = 8_000 } = {}) {
  const get = (url, method = "GET") => fetch(url, { method, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  try {
    const page = await get(address);
    const origin = new URL(address).origin;
    if (new URL(page.url).origin !== origin) return { address, error: `the start page sends to ${new URL(page.url).origin} (a sign-in?)` };
    const html = await page.text();
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(([, src]) => new URL(src, page.url)).filter((url) => url.origin === origin);
    let found;
    for (const url of scripts.slice(0, 6)) {
      const modified = (await get(url.href, "HEAD").catch(() => undefined))?.headers.get("last-modified");
      const at = modified ? Date.parse(modified) : NaN;
      if (!Number.isNaN(at) && (!found || at > Date.parse(found.built))) found = { built: new Date(at).toISOString(), from: url.pathname };
    }
    const own = Date.parse(page.headers.get("last-modified") ?? "");
    if (!found && !Number.isNaN(own)) found = { built: new Date(own).toISOString(), from: new URL(page.url).pathname };
    return found ? { address, ...found } : { address, error: "no Last-Modified on its start page or its scripts" };
  } catch (error) {
    return { address, error: `not reached — ${String(error?.cause?.code ?? error?.name ?? error?.message ?? error)}` };
  }
}

/**
 * What reached a source's ref after a moment — merged later than the stand's build, so not on the stand: each commit on
 * the ref's first-parent line committed after `after` (ISO), with the ticket keys its subject and, for a merge, the
 * commits it brought name. Returns [{ commit, date, subject, keys }], newest first. Throws when git cannot read.
 */
export function mergedAfter(source, after, { timeout = 30_000, keyPattern = GENERIC_KEY } = {}) {
  const ref = refOf(source);
  const log = gitIn(source.repo, ["log", "--first-parent", ref, `--since=${after}`, "--format=%h%x1f%cI%x1f%P%x1f%s", "--", ...(source.folder ? [source.folder] : [])], timeout);
  return log
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\x1f"))
    .filter(([, date]) => Date.parse(date) > Date.parse(after))
    .map(([commit, date, parents, subject]) => {
      const [first, ...merged] = parents.split(" ");
      const brought = merged.length ? gitIn(source.repo, ["log", "--format=%s", `${first}..${commit}`], timeout).split("\n").filter(Boolean) : [];
      return { commit, date, subject, keys: [...new Set([subject, ...brought].flatMap((each) => ticketKeysOf(each, keyPattern)))] };
    });
}

const LAST_GREEN = (root) => path.join(root, "state", "last-green.json");

/** When each app's last full green regression run started: { "<app>": "YYYY-MM-DDTHH:MM:SS" } (older: a bare day). */
export function lastGreenDays(root) {
  try {
    return JSON.parse(fs.readFileSync(LAST_GREEN(root), "utf8"));
  } catch {
    return {};
  }
}

/** A full green regression run: the moment it started becomes the apps' last green run. */
export function markGreen(root, apps, day = momentOf(new Date())) {
  const file = LAST_GREEN(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...lastGreenDays(root), ...Object.fromEntries(apps.map((app) => [app, day])) }, null, 2)}\n`);
}

/** The newest day the product was looked at for an app (state/product-changes/<app>.md `## <day>`), or undefined. */
export function lastLookDay(root, app) {
  const file = path.join(root, "state", "product-changes", `${app}.md`);
  if (!fs.existsSync(file)) return undefined;
  return [...fs.readFileSync(file, "utf8").matchAll(/^## (\d{4}-\d{2}-\d{2})\b/gm)].map(([, day]) => day).sort().at(-1);
}
