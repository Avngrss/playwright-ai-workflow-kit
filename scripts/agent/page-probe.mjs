/**
 * probe — one read-only look at a page as a role's saved session opens it, printing only what a check needs: for a
 * plan's live check and a heal (agents/rules/live-app.md), cheaper than an MCP walk and than a one-off script.
 *
 *   npm run probe -- <app> <role> <path> [--wait "<url part>"] [--count "<locator>"…] [--texts "<locator>"…] [--testid] [--width <px>]
 *   npm run probe -- shop customer /orders --wait api/orders --count "role=row" --texts "role=heading[level=1]"
 *
 * <path>     the page under the app's web address (`/orders?status=paid`).
 * --wait     after the load, waits for the XHR/fetch answer whose URL holds this text; its status is printed.
 * --count    how many elements match each locator — a selector string as page.locator() takes it in either
 *            language: `role=button[name="Save"]`, `text=Paid`, `[data-testid="cart"]`, css.
 * --texts    the inner texts of each locator's matches, trimmed, the first 10.
 * --testid   every element carrying the app's test id attribute (the map's app-wide `test id:`, else data-testid).
 * --width    the window width (default 1280, the height 720) — a phone-size look: --width 375.
 *
 * Prints the final URL, the document's status, the viewport width and the reads asked for — masked: no header, cookie
 * or token; a secret or login of .env, an e-mail → hidden (scripts/agent/page-look.mjs). The browser is the active
 * pack's (`pack.lookAt`). Exit: 0 read · 1 the page could not be opened · 2 a wrong call or no saved session.
 */
import { loadPack } from "../pack/index.mjs";
import { mask, pagePath, readFlags, ROOT, sessionOf, signedOutHint, testIdOf, Wrong } from "./page-look.mjs";

const USAGE = 'npm run probe -- <app> <role> <path> [--wait "<url part>"] [--count "<locator>"…] [--texts "<locator>"…] [--testid] [--width <px>]';
const say = (text) => console.log(mask(text));

function fail(message, usage = true) {
  console.error(mask(`probe: ${message}${usage ? `\n  ${USAGE}` : ""}`));
  process.exit(2);
}

const call = readFlags(process.argv.slice(2), ["count", "texts"], ["wait", "width"], ["testid"]);
if (call.error) fail(call.error);
const [app, role, rawPath, extra] = call.positional;
if (!app || !role || !rawPath) fail("<app> <role> <path> are needed");
if (extra !== undefined) fail(`"${extra}" — one path only; quote locators`);
const width = call.width === undefined ? 1280 : Number(call.width);
if (!(Number.isInteger(width) && width > 0)) fail(`--width "${call.width}" is not a number of pixels`);
let target;
try {
  target = sessionOf(app, role);
} catch (error) {
  if (error instanceof Wrong) fail(error.message, error.usage);
  throw error;
}
const where = pagePath(rawPath);

const pack = await loadPack(ROOT);
const look = await pack.lookAt({
  url: `${target.ui.replace(/\/+$/, "")}${where}`,
  session: target.session,
  width,
  wait: call.wait ?? null,
  count: call.count ?? [],
  texts: call.texts ?? [],
  testIdAttribute: call.testid ? testIdOf(app) : null,
  record: null,
});
if (!look.ok) {
  console.error(mask(`probe: ${where} could not be opened — ${look.error}`));
  process.exit(1);
}

say(`url: ${look.url}`);
say(`document: ${look.status ?? "no response (same-document navigation)"}`);
say(`viewport: ${width} px wide`);
const hint = signedOutHint(look.url, target.ui, app, role);
if (hint) say(`! ${hint}`);
if (call.wait) say(`wait "${call.wait}": ${look.wait ? `${look.wait.method} ${new URL(look.wait.url).pathname} · ${look.wait.status}` : "no such response within 30 s"}`);
for (const { selector, count, error } of look.counts) say(`count ${selector}: ${error ? `not a locator — ${error}` : count}`);
for (const { selector, texts, error } of look.texts) {
  if (error) {
    say(`texts ${selector}: not a locator — ${error}`);
    continue;
  }
  const shown = texts.map((text) => text.replace(/\s+/g, " ").trim());
  say(`texts ${selector}: ${shown.length}${shown.length > 10 ? " (the first 10)" : ""}`);
  for (const text of shown.slice(0, 10)) say(`  - ${JSON.stringify(text.length > 200 ? `${text.slice(0, 200)}…` : text)}`);
}
if (look.testIds) {
  const counted = new Map();
  for (const { value, tag } of look.testIds) counted.set(`${value} · ${tag}`, (counted.get(`${value} · ${tag}`) ?? 0) + 1);
  say(`test ids (${testIdOf(app)}): ${look.testIds.length}`);
  for (const [item, n] of counted) say(`  - ${item}${n > 1 ? ` ×${n}` : ""}`);
}
