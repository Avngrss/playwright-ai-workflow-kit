/**
 * One read-only look at a page as a test opens it — shared by `npm run probe` and `npm run screen:requests`: the
 * app's web address from the map and .env, the role's saved session from state/, the call's flags, and the masking of
 * everything printed. The browser is the active pack's (`pack.lookAt`, scripts/pack/contracts.md §A look at a page):
 * Node Playwright in a TypeScript home, the .venv's Python Playwright in a Python home. It opens the page and reads
 * it; it never clicks, types or sends anything of its own.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const ROOT = process.cwd();
const MAP = path.join(ROOT, "specs", "project-map.md");

/** A wrong call or a missing piece: the message, and whether the usage line follows it. */
export class Wrong extends Error {
  constructor(message, usage = true) {
    super(message);
    this.usage = usage;
  }
}

/** The test home's .env into the process (its own values win), as the tests read it — dotenv from the home, else from the kit. */
export function loadEnv() {
  for (const from of [path.join(ROOT, "package.json"), import.meta.filename]) {
    try {
      createRequire(from)("dotenv").config({ path: path.join(ROOT, ".env"), quiet: true });
      return;
    } catch {
      // no dotenv here — the next place, else the shell's variables only
    }
  }
}

// ── Masking: what a look prints never holds a secret, a login or a person's e-mail ─────────────────────
const SECRET_NAME = /PASSWORD|SECRET|TOKEN|(^|_)KEY$/;
const LOGIN_NAME = /(LOGIN|USER|USERNAME|EMAIL)$/;
export const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;

/** The text with the .env's secret values, its logins, e-mails and tokens hidden. */
export function mask(text) {
  const values = (pattern) =>
    Object.entries(process.env)
      .filter(([name, value]) => pattern.test(name) && value && value.length >= 4)
      .map(([, value]) => value)
      .sort((a, b) => b.length - a.length);
  let out = String(text);
  for (const value of values(SECRET_NAME)) out = out.split(value).join("[secret]");
  for (const value of values(LOGIN_NAME)) out = out.split(value).join("<person>");
  return out
    .replace(EMAIL, "<person>")
    .replace(/(\bBearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, "$1[token]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[token]");
}

// ── The map: an app's addresses and its fenced blocks ─────────────────────────────────────────────────
const mapText = () => (fs.existsSync(MAP) ? fs.readFileSync(MAP, "utf8").replace(/\r\n/g, "\n") : "");

/** An app's fenced block of a kind (```auth, ```app-wide) as key → values: its own, else the one without `platform:`. */
export function mapBlock(kind, app) {
  const blocks = [...mapText().matchAll(new RegExp("```" + kind + "\\n([\\s\\S]*?)```", "g"))].map((match) => {
    const entries = new Map();
    for (const line of match[1].split("\n").map((row) => row.trim())) {
      if (!line || line.startsWith("#") || !line.includes(":")) continue;
      const key = line.slice(0, line.indexOf(":")).trim();
      entries.set(key, [...(entries.get(key) ?? []), line.slice(line.indexOf(":") + 1).trim()]);
    }
    return entries;
  });
  return blocks.find((block) => block.get("platform")?.[0] === app) ?? blocks.find((block) => !block.has("platform"));
}

/** The .env names of an app's web and API addresses — §Apps and services, its UI and API rows — and every app. */
export function addressesOf(app) {
  const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(mapText())?.[1] ?? "";
  const found = { apps: [] };
  for (const row of section.split("\n").filter((line) => line.startsWith("|"))) {
    const [slug, , kind, envCell] = row.split("|").slice(1).map((cell) => cell.trim());
    if (!slug || slug === "Platform" || /^-+$/.test(slug)) continue;
    if (!found.apps.includes(slug)) found.apps.push(slug);
    if (slug !== app) continue;
    const env = /`([A-Z0-9_]+)`/.exec(envCell ?? "")?.[1];
    if (env && /^ui\b/i.test(kind ?? "")) found.ui ??= env;
    if (env && /^api\b/i.test(kind ?? "")) found.api ??= env;
  }
  return found;
}

const expand = (text) => text.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name]?.trim() ?? "");
const hostOf = (address) => {
  try {
    return new URL(address).hostname;
  } catch {
    return undefined;
  }
};

/** Git Bash turns `/orders` into `C:/Program Files/Git/orders` — undone; a path without `/` gets one. */
export function pagePath(arg) {
  const rewritten = /^[A-Za-z]:[\\/].*?[\\/]Git[\\/](.*)$/.exec(arg);
  const value = rewritten ? rewritten[1].replace(/\\/g, "/") : arg;
  return value.startsWith("/") ? value : `/${value}`;
}

/**
 * Where a page of an app opens and which saved session opens it: { ui, api, session } — `state/<app>.<role>.<host>.session.json`
 * as the sign-in wrote it (both packs name it so); several hosts → the one of the ```auth `start:` address or the web
 * app's, else the newest. Throws Wrong for what is missing.
 */
export function sessionOf(app, role) {
  loadEnv();
  const names = addressesOf(app);
  if (!names.apps.includes(app)) throw new Wrong(`no app "${app}" in specs/project-map.md §Apps and services (apps: ${names.apps.join(", ") || "none yet"})`);
  if (!names.ui) throw new Wrong(`${app} has no web app in specs/project-map.md §Apps and services — nothing to open`);
  const ui = process.env[names.ui]?.trim();
  if (!ui || !/^https?:\/\/\S+$/.test(ui)) throw new Wrong(`${names.ui} is not set in .env (an http(s) address) — the address of ${app}'s web app`);
  const api = names.api ? process.env[names.api]?.trim() || undefined : undefined;
  const own = new RegExp(`^${app.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.${role.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.(.+)\\.session\\.json$`);
  const dir = path.join(ROOT, "state");
  const saved = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).flatMap((name) => (own.test(name) ? [{ name, host: own.exec(name)[1] }] : []));
  if (!saved.length) throw new Wrong(`no saved session of ${app} ${role} — run \`npm run auth:sign-in -- ${app} ${role}\` first`, false);
  const start = mapBlock("auth", app)?.get("start")?.[0];
  const wanted = [start && hostOf(expand(start)), hostOf(ui)].filter(Boolean);
  const newest = () => saved.map((each) => ({ ...each, at: fs.statSync(path.join(dir, each.name)).mtimeMs })).sort((a, b) => b.at - a.at)[0];
  const chosen = wanted.map((host) => saved.find((each) => each.host === host)).find(Boolean) ?? newest();
  return { ui, api, session: path.join(dir, chosen.name), host: chosen.host };
}

/** The values after each flag: `multi` ones take every value up to the next `--` flag, `single` one, `bare` none. */
export function readFlags(argv, multi, single, bare) {
  const call = { positional: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const name = arg.startsWith("--") ? arg.slice(2) : null;
    if (name && multi.includes(name)) {
      const values = [];
      while (argv[index + 1] !== undefined && !argv[index + 1].startsWith("--")) values.push(argv[(index += 1)]);
      if (!values.length) return { error: `${arg} needs a value` };
      call[name] = [...(call[name] ?? []), ...values];
    } else if (name && single.includes(name)) {
      if (argv[index + 1] === undefined) return { error: `${arg} needs a value` };
      call[name] = argv[(index += 1)];
    } else if (name && bare.includes(name)) call[name] = true;
    else if (name) return { error: `unknown option ${arg}` };
    else call.positional.push(arg);
  }
  return call;
}

/** The page ended on another host than the app's — the saved session no longer opens it (a sign-in page). */
export function signedOutHint(finalUrl, ui, app, role) {
  const [end, own] = [hostOf(finalUrl), hostOf(ui)];
  return end && own && end !== own ? `the page ended on another host — the saved session may have expired: \`npm run auth:sign-in -- ${app} ${role}\`` : null;
}

/** The app's test id attribute: the ```app-wide `test id:` line of the map, else data-testid. */
export const testIdOf = (app) => mapBlock("app-wide", app)?.get("test id")?.[0] ?? "data-testid";
