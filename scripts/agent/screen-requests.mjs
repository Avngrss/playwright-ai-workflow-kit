/**
 * screen:requests — the requests a screen sends when it opens, as an entry of the screen map (agents/rules/live-app.md
 * §The screen map). Opens the page as `npm run probe` does (the role's saved session, the pack's browser), records
 * every XHR/fetch to the app's API address and prints:
 *
 *   ## <screen> — <path> — seen <YYYY-MM-DD> as <role>
 *   <!-- - <element as the case names it> → `<locator>` · test id: yes | no · in: <the block it sits in> -->
 *   - Requests:
 *     - load → GET /api/orders?status=paid · 200: [{"id":"o-1","total":120},…(+24)]
 *
 *   npm run screen:requests -- <app> <role> <path> --screen "<name as a person says it>" [--wait "<url part>"] [--write]
 *
 * --screen   the screen's name as a person (and the case) says it — the entry's header.
 * --wait     also waits for the XHR/fetch answer whose URL holds this text before the record ends.
 * --write    appends the entry to state/screen-map/<app>.md (git-ignored; created when missing).
 *
 * Read-only. The elements are the agent's to add, by the cases' steps (the commented line is their place). Never in
 * the output: headers, cookies, tokens, a secret field (`…token`, `…password`, `apiKey` → `<hidden>`); an e-mail, a
 * person's fields (firstName, email…), a person's id (userId, ownerId…) and the name and id inside a person (author,
 * customer…) → `<person>` — a shop's or an item's name stays; answers cut to a list's first item and ~300 characters.
 * A request repeated with the same status is listed once (×n). Exit: 0 printed · 1 the page could not be opened · 2 a
 * wrong call.
 */
import fs from "node:fs";
import path from "node:path";
import { loadPack } from "../pack/index.mjs";
import { EMAIL, mask, pagePath, readFlags, ROOT, sessionOf, signedOutHint, Wrong } from "./page-look.mjs";

const USAGE = 'npm run screen:requests -- <app> <role> <path> --screen "<name as a person says it>" [--wait "<url part>"] [--write]';
const MAX = 300;

function fail(message, usage = true) {
  console.error(mask(`screen:requests: ${message}${usage ? `\n  ${USAGE}` : ""}`));
  process.exit(2);
}

// A person's own fields; a plain "name" is a person's only inside a person (author.name) — a shop's or an item's stays.
const PERSON_FIELD = /^(first_?name|last_?name|middle_?name|full_?name|display_?name|user_?name|e-?mail|.+_?email|phone(_?number)?)$/i;
const PERSON_ID = /^(user|member|person|employee|customer|author|assignee|owner|reporter|creator)_?id$/i;
const PERSON_OBJECT = /^(user|member|person|employee|customer|author|assignee|owner|reporter|creator|user_?profile|profile)s?$/i;
// A secret is named so at its end (accessToken, apiKey) — a count of tokens (aiTokens) is not one.
const SECRET_FIELD = /(token|secret|password|passwd|api_?key|authorization|cookie|session_?id)$/i;

/** An answer made safe and short: people out, secrets out, every list cut to its first item. */
function trimmed(value, person = false) {
  if (Array.isArray(value)) return value.length ? [trimmed(value[0], person), ...(value.length > 1 ? [`…(+${value.length - 1})`] : [])] : [];
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        const plain = item !== null && typeof item !== "object";
        if (SECRET_FIELD.test(key) && plain) return [key, "<hidden>"];
        if (plain && (PERSON_FIELD.test(key) || PERSON_ID.test(key) || (person && /^(name|id)$/i.test(key)))) return [key, "<person>"];
        return [key, trimmed(item, PERSON_OBJECT.test(key))];
      }),
    );
  }
  return typeof value === "string" ? value.replace(EMAIL, "<person>") : value;
}

/** The trimmed answer as one line: JSON with `…(+n)` markers unquoted, cut at ~300 characters. */
function shown(text) {
  if (text === undefined || text === null || text === "") return "(empty)";
  let line;
  try {
    line = JSON.stringify(trimmed(JSON.parse(text))).replace(/"(…\(\+\d+\))"/g, "$1");
  } catch {
    line = text.replace(/\s+/g, " ").trim().replace(EMAIL, "<person>");
  }
  return line.length > MAX ? `${line.slice(0, MAX)}…` : line;
}

/** The path with its query, readable, the e-mails in it hidden. */
function pathOf(url) {
  const address = new URL(url);
  const text = `${address.pathname}${address.search}`;
  let readable = text;
  try {
    readable = decodeURIComponent(text);
  } catch {
    // a malformed escape — as sent
  }
  return readable.replace(EMAIL, "<person>");
}

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

const call = readFlags(process.argv.slice(2), [], ["screen", "wait"], ["write"]);
if (call.error) fail(call.error);
const [app, role, rawPath, extra] = call.positional;
if (!app || !role || !rawPath) fail("<app> <role> <path> are needed");
if (extra !== undefined) fail(`"${extra}" — one path only; quote the screen's name`);
if (!call.screen?.trim()) fail('--screen "<name as a person says it>" is missing');
let target;
try {
  target = sessionOf(app, role);
} catch (error) {
  if (error instanceof Wrong) fail(error.message, error.usage);
  throw error;
}
const where = pagePath(rawPath);
// The API's address when the app has one, else every request to the web app's own origin.
const record = target.api ? target.api.replace(/\/+$/, "") : `${new URL(target.ui).origin}/`;

const pack = await loadPack(ROOT);
const look = await pack.lookAt({ url: `${target.ui.replace(/\/+$/, "")}${where}`, session: target.session, width: 1280, wait: call.wait ?? null, count: [], texts: [], testIdAttribute: null, record });
if (!look.ok) {
  console.error(mask(`screen:requests: ${where} could not be opened — ${look.error}`));
  process.exit(1);
}

// One line per request and answer status: a polled or repeated request counted, not listed again.
const counted = new Map();
for (const request of look.requests) {
  const sent = request.sent ? ` · sent: ${shown(request.sent)}` : "";
  const key = `${request.method} ${pathOf(request.url)}${sent} · ${request.status}`;
  const known = counted.get(key);
  if (known) known.n += 1;
  else counted.set(key, { key, answer: shown(request.body), n: 1 });
}
const lines = [...counted.values()].map(({ key, answer, n }) => `  - load → ${key}${n > 1 ? ` ×${n}` : ""}: ${answer}`);
const shownPath = new URL(look.url).pathname === where.split("?")[0] ? where : `${where} (ended on ${pathOf(look.url)})`;
const entry = mask(
  [
    `## ${call.screen.trim()} — ${shownPath} — seen ${today()} as ${role}`,
    "<!-- - <element as the case names it> → `<locator>` · test id: yes | no · in: <the block it sits in> -->",
    "- Requests:",
    ...(lines.length ? lines : ["  - load → none to the API"]),
  ].join("\n"),
);

const hint = signedOutHint(look.url, target.ui, app, role);
if (hint) console.error(`! ${hint}`);
console.log(entry);
if (call.write) {
  const file = path.join(ROOT, "state", "screen-map", `${app}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.writeFileSync(file, `${before}${before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : ""}${entry}\n`, "utf8");
  console.log(`\nwritten: state/screen-map/${app}.md`);
}
