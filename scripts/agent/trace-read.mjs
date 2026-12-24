/**
 * A test's trace as text — what it did, step by step, with the page's requests, its console errors and where it
 * failed — so a red or unstable test is read from what happened, not guessed (the verify skill §8.2).
 *
 *   npm run trace:read -- test-results/<test folder>          the trace.zip inside it (each, when a retry left two)
 *   npm run trace:read -- <path>/trace.zip
 *   npm run trace:read -- test-results                         every trace of the last run, one after another
 *   … --all                                                    with fixtures and hooks (hidden unless they failed)
 *   … --aria                                                   with the page's accessibility tree after each step
 *
 * Reads the zip Playwright writes in either pack: the test runner's steps (test.trace, TypeScript) or, without them,
 * the browser's own calls (the Python pack's trace), its network (*.network) and its console. Typed values were taken
 * out by the secret scrub before the zip was kept. Prints no request headers or bodies. A trace with aria snapshots
 * (both packs record them: playwright.config.ts, the Python pack's fixtures/base.py) adds, after each step that changed
 * the page, what appeared and what went (`◦ page: + button "Pay" · − text "12.00"`) — the steps before the failure,
 * read as the user sees them; --aria prints the whole tree after each step.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

/** Every trace.zip at a path: the file itself, or each one under a folder, newest last. */
export function tracesAt(at) {
  if (!fs.existsSync(at)) return [];
  if (fs.statSync(at).isFile()) return [at];
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "trace.zip") found.push(full);
    }
  };
  walk(at);
  return found.sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
}

/** The text files of a zip by name — stored or deflated entries, as Playwright writes them. */
function unzip(file) {
  const zip = fs.readFileSync(file);
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error(`${file} is not a zip file`);
  const files = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (!/\.(trace|network)$/.test(name) && !/^aria\/.+\.json$/.test(name)) continue;
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    files.set(name, (method === 8 ? zlib.inflateRawSync(data) : data).toString("utf8"));
  }
  return files;
}

const lines = (text) =>
  (text ?? "")
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
// eslint-disable-next-line no-control-regex
const plain = (text) => String(text ?? "").replace(/\u001b\[[0-9;]*m/g, "");
const firstLines = (text, count = 6) => plain(text).split("\n").filter((line) => line.trim() && !/^\s+at /.test(line)).slice(0, count).join(" ⏎ ");
const cut = (text, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** An aria snapshot's tree as lines, one node each: `role "name": text`, indented by depth (its boxes left out). */
export function ariaLines(nodes, depth = 0) {
  return (Array.isArray(nodes) ? nodes : []).flatMap((node) => {
    const own = [node.role, node.name ? `"${cut(String(node.name), 80)}"` : "", node.level ? `[level ${node.level}]` : ""].filter(Boolean).join(" ");
    const text = node.text ? `${own ? ": " : ""}${cut(String(node.text), 80)}` : "";
    const line = own || text ? [`${"  ".repeat(depth)}${own}${text}`] : [];
    return [...line, ...ariaLines(node.children, depth + (line.length ? 1 : 0))];
  });
}

/** What appeared and what went between two aria snapshots: `+ a · + b · − c`, three of each at most; "" unchanged. */
export function ariaChange(was, now) {
  const left = new Map();
  for (const line of was.map((each) => each.trim())) left.set(line, (left.get(line) ?? 0) + 1);
  const added = [];
  for (const line of now.map((each) => each.trim())) {
    if (left.get(line)) left.set(line, left.get(line) - 1);
    else added.push(line);
  }
  const gone = [...left].flatMap(([line, count]) => Array(count).fill(line));
  const shown = (lines, mark) => [...lines.slice(0, 3).map((line) => `${mark} ${line}`), ...(lines.length > 3 ? [`${mark} ${lines.length - 3} more`] : [])];
  return [...shown(added, "+"), ...shown(gone, "−")].join(" · ");
}

/** One trace as text: a header, its events on one clock, the page at the failure and the errors. */
export function readTrace(file, { all = false, aria = false } = {}) {
  const files = unzip(file);
  const test = lines(files.get("test.trace"));
  const browser = [...files].filter(([name]) => name.endsWith(".trace") && name !== "test.trace").flatMap(([, text]) => lines(text));
  const network = [...files].filter(([name]) => name.endsWith(".network")).flatMap(([, text]) => lines(text));
  // The steps: the test runner's (TypeScript) or, without them, the browser's calls (Python).
  const calls = test.some(({ type }) => type === "before") ? test : browser;
  const options = test.find(({ type }) => type === "context-options") ?? browser.find(({ type }) => type === "context-options") ?? {};
  const events = [];

  // test.step, the Playwright calls and checks under them; fixtures and hooks only when failed (or --all).
  const before = new Map(calls.filter(({ type }) => type === "before").map((entry) => [entry.callId, entry]));
  const after = new Map(calls.filter(({ type }) => type === "after").map((entry) => [entry.callId, entry]));
  const wrapper = (entry) => entry.method === "hook" || entry.method === "fixture";
  const shown = (entry) => all || !wrapper(entry) || Boolean(after.get(entry.callId)?.error);
  const depth = (entry) => {
    let level = 0;
    for (let parent = before.get(entry.parentId); parent; parent = before.get(parent.parentId)) if (shown(parent)) level += 1;
    return level;
  };
  // The error is said once, where it happened: at the deepest failed entry shown, not again on each step around it.
  const failedParents = new Set([...before.values()].filter((entry) => shown(entry) && after.get(entry.callId)?.error).map(({ parentId }) => parentId));
  for (const entry of before.values()) {
    if (!shown(entry)) continue;
    const done = after.get(entry.callId);
    const took = done?.endTime !== undefined ? ` (${((done.endTime - entry.startTime) / 1000).toFixed(1)}s)` : " (did not end)";
    const what = [entry.title ?? entry.apiName ?? entry.method, entry.subtitle].filter(Boolean).join(" — ");
    const failed = done?.error && !failedParents.has(entry.callId) ? `\n${"  ".repeat(depth(entry) + 2)}✗ ${cut(firstLines(done.error.message), 400)}` : "";
    events.push({ time: entry.startTime, text: `${"  ".repeat(depth(entry))}${entry.method === "test.step" ? "▸ " : ""}${cut(what)}${took}${failed}` });
  }

  // The page's requests, on the same clock: method, status, address — a failed or 4xx/5xx one marked.
  let origin;
  for (const { snapshot } of network.filter(({ type }) => type === "resource-snapshot")) {
    const url = new URL(snapshot.request.url);
    origin ??= url.origin;
    const status = snapshot.response?.status ?? 0;
    const failure = snapshot.response?._failureText ?? (status <= 0 ? "no answer" : "");
    const mark = failure || status >= 400 ? "✗ " : "";
    const where = url.origin === origin ? `${url.pathname}${url.search}` : url.href;
    events.push({ time: snapshot._monotonicTime ?? 0, text: `    ${mark}→ ${snapshot.request.method} ${cut(where, 120)} ${failure || status}` });
  }

  // What each step changed on the page, from its aria snapshot after it (a trace recorded with them): per page, the
  // change from the last one; --aria, the whole tree.
  const lastTree = new Map();
  for (const entry of browser.filter(({ type, phase }) => type === "aria-snapshot" && phase === "after").sort((a, b) => a.timestamp - b.timestamp)) {
    let tree;
    try {
      tree = ariaLines(JSON.parse(files.get(entry.file) ?? "null"));
    } catch {
      continue;
    }
    const change = ariaChange(lastTree.get(entry.pageId) ?? [], tree);
    lastTree.set(entry.pageId, tree);
    if (aria) events.push({ time: entry.timestamp, text: ["    ◦ page:", ...tree.map((line) => `        ${line}`)].join("\n") });
    else if (change) events.push({ time: entry.timestamp, text: `    ◦ page: ${cut(change, 300)}` });
  }

  // What the page said: console errors and warnings, page errors.
  for (const entry of browser) {
    if (entry.type === "console" && /error|warn/.test(entry.messageType ?? "")) events.push({ time: entry.time, text: `    ! console ${entry.messageType}: ${cut(plain(entry.text), 200)}` });
    if (entry.type === "event" && entry.method === "pageError") events.push({ time: entry.time, text: `    ! page error: ${cut(firstLines(entry.params?.error?.error?.message ?? JSON.stringify(entry.params)), 200)}` });
  }

  const start = Math.min(...[...before.values()].map(({ startTime }) => startTime), ...events.map(({ time }) => time));
  const atFailure = options.annotations?.find(({ type }) => type === "page-at-failure")?.description;
  const errors = test.filter(({ type }) => type === "error").map(({ message }) => firstLines(message, 10));
  const out = [`Trace ${path.relative(process.cwd(), file)}${options.title ? ` — ${options.title}` : ""}`];
  for (const { time, text } of events.sort((a, b) => a.time - b.time)) out.push(`+${((time - start) / 1000).toFixed(2).padStart(6)}s ${text}`);
  if (atFailure) out.push(`Page at failure: ${atFailure}`);
  for (const error of errors) out.push(`Failed: ${cut(error, 600)}`);
  return out.join("\n");
}

function main(args) {
  const target = args.find((arg) => !arg.startsWith("--"));
  if (!target) {
    console.error("npm run trace:read -- <test-results folder | trace.zip> [--all] [--aria]");
    process.exit(2);
  }
  const traces = tracesAt(target);
  if (!traces.length) {
    console.error(`No trace.zip at ${target} — a test keeps its trace when it fails; a passing one, run it with tracing on`);
    process.exit(1);
  }
  console.log(traces.map((file) => readTrace(file, { all: args.includes("--all"), aria: args.includes("--aria") })).join("\n\n"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
