/**
 * `npm run probe` and `npm run screen:requests` — `npm run kit:test`: one look at a tiny local app (an orders page that
 * loads its list from a JSON API) as a role's saved session, in a TypeScript home (Node Playwright) and in a Python home
 * (the venv's Python Playwright, bin/test/python-home.mjs): the counts, texts, test ids and width the probe reads, and
 * a screen-map entry with the request, a trimmed answer, people masked and no secret, cookie or token.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT, PACK, pytestVenv } from "./python-home.mjs";

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);

// Made-up values built at run time: no token-shaped literal in the repository for secret scanners.
const madeUp = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
const TOKEN = madeUp("tok");
const COOKIE = madeUp("sid");
const PAGE = `<!doctype html><title>Orders</title><h1>Orders</h1><ul id="list"></ul>
<script>
fetch("/api/orders?status=paid").then((r) => r.json()).then((answer) => {
  for (const order of answer.items) {
    const row = document.createElement("li");
    row.setAttribute("data-testid", "order-row");
    row.textContent = order.id + " · " + order.ownerEmail;
    document.getElementById("list").append(row);
  }
});
</script>`;
const ORDERS = {
  items: [1, 2, 3].map((n) => ({ id: `o-${n}`, total: 10 * n, ownerEmail: `buyer${n}@example.com`, customer: { id: `c-${n}`, name: "Ann Lee" }, shop: { name: "Corner Shop" } })),
  accessToken: TOKEN,
};

/** The app: the page, its list's answer, and every cookie it was sent counted. */
function startApp(t) {
  const seen = { cookies: [] };
  const server = http.createServer((request, response) => {
    seen.cookies.push(request.headers.cookie ?? "");
    if (request.url.startsWith("/api/orders")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(ORDERS));
    } else {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(PAGE);
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      t.after(() => server.close());
      resolve({ url: `http://127.0.0.1:${server.address().port}`, seen });
    });
  });
}

/** A test home: the map's shop rows, the role's saved session (a cookie the app reads). */
function home(t, language) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kit-page-look-${language}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const map = fs.readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8").replace(/\r\n/g, "\n").replace("| default | default-ui | UI |", "| shop | shop-web | UI |").replace("| default | default-api | API |", "| shop | shop-api | API |");
  write("package.json", JSON.stringify({ name: "page-look", private: true, kit: { language } }));
  write("specs/project-map.md", map);
  write("state/shop.customer.127.0.0.1.session.json", JSON.stringify({ cookies: [{ name: "sid", value: COOKIE, domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] }));
  return dir;
}

/** The kit's scripts as a home of that language has them: core's, with the Python pack's beside them for Python. */
function scriptsFor(t, language) {
  if (language === "ts") return path.join(KIT, "scripts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-page-look-scripts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(KIT, "scripts"), path.join(dir, "scripts"), { recursive: true });
  fs.cpSync(path.join(PACK, "scripts"), path.join(dir, "scripts"), { recursive: true });
  return path.join(dir, "scripts");
}

/** A script run without blocking this process (the app answers from here). */
function run(scripts, script, cwd, env, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(scripts, "agent", script), ...args], { cwd, env: { ...process.env, ...env } });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("close", (status) => resolve({ status, out }));
  });
}

for (const language of ["ts", "python"]) {
  test(`probe and screen:requests in a ${language === "ts" ? "TypeScript" : "Python"} home: the reads asked for, a screen-map entry with nothing secret`, { timeout: 600_000 }, async (t) => {
    const env = {};
    if (language === "python") {
      const python = pythonCommand(PACK);
      if (!python) return t.skip("no Python on this machine (set AQA_PYTHON)");
      const venv = pytestVenv(python);
      if (!venv.python) return t.skip(venv.why);
      env.AQA_PYTHON = venv.python;
    }
    const app = await startApp(t);
    const dir = home(t, language);
    const scripts = scriptsFor(t, language);
    Object.assign(env, { UI_BASE_URL: app.url, API_BASE_URL: `${app.url}/api`, SHOP_LOGIN: "buyer2@example.com" });

    const probe = await run(scripts, "page-probe.mjs", dir, env, ["shop", "customer", "/orders", "--wait", "api/orders", "--count", "[data-testid=order-row]", "--texts", "h1", "[data-testid=order-row]", "--testid", "--width", "375"]);
    assert.equal(probe.status, 0, probe.out);
    assert.match(probe.out, /^document: 200$/m);
    assert.match(probe.out, /^viewport: 375 px wide$/m);
    assert.match(probe.out, /^wait "api\/orders": GET \/api\/orders · 200$/m);
    assert.match(probe.out, /^count \[data-testid=order-row\]: 3$/m);
    assert.match(probe.out, /^ {2}- "Orders"$/m);
    assert.match(probe.out, /^ {2}- "o-1 · <person>"$/m, "an e-mail on the page is masked");
    assert.match(probe.out, /^test ids \(data-testid\): 3$/m);
    assert.match(probe.out, /^ {2}- order-row · li ×3$/m);
    assert.ok(app.seen.cookies.some((cookie) => cookie.includes(COOKIE)), "the page opened with the role's saved session");

    const entry = await run(scripts, "screen-requests.mjs", dir, env, ["shop", "customer", "/orders", "--screen", "Paid orders", "--write"]);
    assert.equal(entry.status, 0, entry.out);
    assert.match(entry.out, /^## Paid orders — \/orders — seen \d{4}-\d{2}-\d{2} as customer$/m);
    const line = entry.out.split("\n").find((each) => each.startsWith("  - load → "));
    assert.equal(
      line,
      '  - load → GET /api/orders?status=paid · 200: {"items":[{"id":"o-1","total":10,"ownerEmail":"<person>","customer":{"id":"<person>","name":"<person>"},"shop":{"name":"Corner Shop"}},…(+2)],"accessToken":"<hidden>"}',
    );
    for (const secret of [TOKEN, COOKIE, "example.com", "Ann Lee"]) assert.ok(!entry.out.includes(secret), `no ${secret} in the entry`);
    const saved = fs.readFileSync(path.join(dir, "state", "screen-map", "shop.md"), "utf8");
    assert.ok(saved.includes(line) && saved.startsWith("## Paid orders"), "--write appends the entry to the app's screen map");

    const signedOut = await run(scripts, "page-probe.mjs", dir, env, ["shop", "manager", "/orders"]);
    assert.equal(signedOut.status, 2);
    assert.match(signedOut.out, /no saved session of shop manager — run `npm run auth:sign-in -- shop manager` first/);
  });
}
