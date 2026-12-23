/**
 * The plan's chores by command — `npm run kit:test`: a new plan's sections in the template's shape (plan:block --new),
 * a block moved to Not now with everything after it renumbered (plan:not-now), a change-log line and a correction
 * (plan:log), the cases' quoted texts looked for in the product (case:texts) and the confirm's regression-scope lines
 * (plan:confirm). Each runs the kit's script in a temp folder.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderConfirm } from "../../scripts/agent/plan-confirm.mjs";

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLAN = "specs/shop/account/addresses/addresses.md";
const AUTH = ["```auth", "platform: shop", "ui: form", "roles: customer, manager", "default role: customer", "```"].join("\n");

/** A temp folder removed after the test — retried, and left to the OS when Windows still holds it (a git process ending). */
const removeLater = (t, dir) =>
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // still busy: the temp folder's own cleanup takes it
    }
  });

/** A test home with the kit's map (app "shop": UI and API, a sign-in with two roles); `run` a kit script there. */
function home(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-plan-tools-"));
  removeLater(t, dir);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const map = fs
    .readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace("| default | default-ui | UI |", "| shop | shop-web | UI |")
    .replace("| default | default-api | API |", "| shop | shop-api | API |")
    .replace("## External systems", `${AUTH}\n\n## External systems`);
  write("specs/project-map.md", map);
  const run = (script, ...args) => {
    const done = spawnSync(process.execPath, [path.join(KIT, "scripts", "agent", script), ...args], { cwd: dir, encoding: "utf8" });
    return { status: done.status, out: `${done.stdout}${done.stderr}` };
  };
  return { dir, write, run, read: (file) => fs.readFileSync(path.join(dir, file), "utf8") };
}

/** The template of agents/rules/plans.md §Plan body: [{ heading, keys }] — each `## ` section and its `- <key>:` field lines. */
function templateSections() {
  const rule = fs.readFileSync(path.join(KIT, "agents", "rules", "plans.md"), "utf8").replace(/\r\n/g, "\n");
  const body = /^## Plan body[\s\S]*?```markdown\n([\s\S]*?)```/m.exec(rule)[1];
  return sectionsOf(body).map(({ heading, keys }) => ({ heading: heading.replace(/\s*\((?:a plan with UI cases|a journey plan)\)$/, ""), keys }));
}

/** A plan's `## ` sections in order with their `- <key>:` field lines (the header as "#"), the Test cases' blocks left out. */
function sectionsOf(text) {
  const sections = [{ heading: "#", keys: [] }];
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) sections.push({ heading: line.slice(3).trim(), keys: [] });
    else if (line.startsWith("### ")) sections.at(-1).inBlock = true;
    else if (!sections.at(-1).inBlock) {
      const key = /^- ([A-Za-z][\w ]*?):/.exec(line)?.[1];
      if (key) sections.at(-1).keys.push(key);
    }
  }
  return sections.map(({ heading, keys }) => ({ heading, keys }));
}

test("plan:block --new writes the template's sections in its order, the targets and roles from the map; a plan that exists is refused", (t) => {
  const { run, read, write } = home(t);
  const made = run("plan-block.mjs", PLAN, "--new", "--title", "Addresses", "--ticket", "SHOP-12");
  assert.equal(made.status, 0, made.out);
  const written = read(PLAN);
  const optional = new Set(["Review", "Escaped bugs", "Marked"]);
  const expected = templateSections()
    .filter(({ heading }) => heading !== "E2E brief")
    .map(({ heading, keys }) => ({ heading, keys: keys.filter((key) => !optional.has(key)) }));
  assert.deepEqual(sectionsOf(written.replace(/\r\n/g, "\n")), expected);
  assert.match(written, /^# Account — Addresses$/m);
  assert.match(written, /^- Ticket: SHOP-12$/m);
  assert.match(written, /^- UI app: shop-web \/ env UI_BASE_URL$/m);
  assert.match(written, /^- API service: shop-api \/ env API_BASE_URL$/m);
  assert.match(written, /^- auth as: none \| action \| precondition · role: customer \(default\) \| manager$/m);
  assert.match(written, /^- \d{4}-\d{2}-\d{2} — new plan — cases affected: none, new plan$/m);

  const journey = run("plan-block.mjs", "specs/e2e/shop/account/add-address-then-order.md", "--new", "--title", "Add an address, then order to it");
  assert.equal(journey.status, 0, journey.out);
  const own = new Set(["Owners", "Scope", "Browsers, phone, screenshots", "API brief", "UI brief"]);
  assert.deepEqual(
    sectionsOf(read("specs/e2e/shop/account/add-address-then-order.md").replace(/\r\n/g, "\n")).map(({ heading }) => heading),
    templateSections().map(({ heading }) => heading).filter((heading) => !own.has(heading)),
  );

  const again = run("plan-block.mjs", PLAN, "--new", "--title", "Addresses");
  assert.equal(again.status, 1);
  // The map names the TMS regression mark: a new plan of TMS cases gets its - Marked: line; one linking no cases does not.
  write("specs/project-map.md", read("specs/project-map.md").replace("- TMS regression mark: none", '- TMS regression mark: tag "regression"'));
  const fromCases = run("plan-block.mjs", "specs/shop/account/cards/cards.md", "--new", "--title", "Cards", "--cases", 'TMS folder "Cards"');
  assert.equal(fromCases.status, 0, fromCases.out);
  assert.match(read("specs/shop/account/cards/cards.md"), /^- Cases: TMS folder "Cards"\r?\n- Marked: <the set's cases carrying the TMS regression mark tag "regression"> \| none$/m);
  run("plan-block.mjs", "specs/shop/account/notes/notes.md", "--new", "--title", "Notes", "--cases", "none");
  assert.doesNotMatch(read("specs/shop/account/notes/notes.md"), /^- Marked:/m);
  assert.match(again.out, /exists — its blocks are added without --new/);
  const block = run("plan-block.mjs", PLAN, "--title", "Customer adds an address", "--owner", "UI");
  assert.equal(block.status, 0, block.out);
  assert.match(read(PLAN), /^### 1\. Customer adds an address$/m);
});

const caseBlock = (number, title, extra = []) =>
  [`### ${number}. ${title}`, "- Level: UI — the list on this screen · Tag: @regression · Role: customer · TMS: —", "- Status: ready to implement now", "- Steps:", "  1. Open the addresses", ...extra, ""].join("\n");

test("plan:not-now moves a block out, renumbers the blocks and #N after it in the plan and the map, keeps the change log", (t) => {
  const { write, run, read } = home(t);
  write(
    PLAN,
    [
      "# Account — Addresses",
      "",
      "## Test cases",
      caseBlock(1, "Customer adds an address"),
      caseBlock(2, "The list shows the label as typed"),
      caseBlock(3, "Customer picks a delivery date"),
      "## Browsers, phone, screenshots",
      "- browsers: #3 @cross-browser — a native date input",
      "",
      "## Not now",
      "",
      "## Change log",
      "- 2026-11-20 — #2 and #3 added — cases affected: none",
      "",
      "## UI brief",
      "- the addresses page; the label of #2",
      "- Locks: `address-book` — the account's addresses — cases #1, #3",
      "",
    ].join("\n"),
  );
  write("specs/project-map.md", `${read("specs/project-map.md")}\n- shop · the date picker remembers the last month · addresses #3 · its helper opens the current month\n`);
  const moved = run("plan-tools.mjs", "not-now", PLAN, "2", "--status", "Postponed", "--reason", "not regression: a label's text");
  assert.equal(moved.status, 0, moved.out);
  const plan = read(PLAN);
  assert.deepEqual([...plan.matchAll(/^### (\d+)\. (.+)$/gm)].map(([, n, title]) => `${n} ${title}`), ["1 Customer adds an address", "2 Customer picks a delivery date"]);
  assert.match(plan, /^- browsers: #2 @cross-browser — a native date input$/m);
  assert.match(plan, /^- Locks: `address-book` — the account's addresses — cases #1, #2$/m);
  assert.match(plan, /^- 2026-11-20 — #2 and #3 added — cases affected: none$/m, "the change log keeps its numbers");
  assert.match(plan, /^- The list shows the label as typed · TMS: — · Postponed since \d{4}-\d{2}-\d{2} — not regression: a label's text$/m);
  assert.match(read("specs/project-map.md"), /addresses #2 · its helper/);
  assert.match(moved.out, /! the plan still names #2 \(the moved block\): - the addresses page; the label of #2/);

  const blocked = run("plan-tools.mjs", "not-now", PLAN, "1", "--status", "Blocked", "--reason", "step 1: no account with addresses");
  assert.equal(blocked.status, 1);
  assert.match(blocked.out, /Blocked needs --searched/);
});

test("plan:log appends a change-log line, and a correction under Manual case corrections made before the change log", (t) => {
  const { write, run, read } = home(t);
  write(PLAN, ["# Account — Addresses", "", "## Test cases", caseBlock(1, "TC-7 · Customer adds an address"), "## Change log", "- 2026-11-20 — new plan — cases affected: none, new plan", "", "## UI brief", "- the addresses page", ""].join("\n"));
  const logged = run("plan-tools.mjs", "log", PLAN, "TC-7 step 2: the message as the screen shows it", "--cases", "TC-7", "--correction", 'TC-7 step 2 — expected "Saved" → "Address saved"');
  assert.equal(logged.status, 0, logged.out);
  const plan = read(PLAN).replace(/\r\n/g, "\n");
  assert.match(plan, /## Manual case corrections\n- TC-7 step 2 — expected "Saved" → "Address saved"\n\n## Change log\n- 2026-11-20 — new plan — cases affected: none, new plan\n- \d{4}-\d{2}-\d{2} — TC-7 step 2: the message as the screen shows it — cases affected: TC-7\n\n## UI brief/);
  const wrong = run("plan-tools.mjs", "log", PLAN, "a fix", "--correction", "TC-7 step 2 — the text changed");
  assert.equal(wrong.status, 1);
  const mark = run("plan-tools.mjs", "log", PLAN, "TC-7 kept out: a text", "--cases", "TC-7", "--correction", 'TC-7 — TMS mark: remove "regression" — not regression: a label text');
  assert.equal(mark.status, 0, mark.out);
  assert.match(read(PLAN).replace(/\r\n/g, "\n"), /^- TC-7 — TMS mark: remove "regression" — not regression: a label text$/m);
  assert.equal(run("plan-tools.mjs", "log", PLAN, "a fix", "--correction", 'TC-7 — TMS mark: drop "regression" — why').status, 1);
});

test("case:texts names the quoted texts of the planned cases the product's source does not hold", (t) => {
  const { dir, write, run } = home(t);
  const product = path.join(dir, "..", `${path.basename(dir)}-product`);
  removeLater(t, product);
  fs.mkdirSync(path.join(product, "web", "src"), { recursive: true });
  fs.writeFileSync(path.join(product, "web", "src", "messages.json"), '{ "saved": "Address saved", "title": "Your addresses" }\n');
  const git = (...args) => execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd: product, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "texts");
  write(
    PLAN,
    [
      "# Account — Addresses",
      "",
      "## Test cases",
      "### 1. TC-7 · Customer adds an address",
      "- Level: UI — the list on this screen · Tag: @regression · Role: customer · TMS: TC-7",
      "- Status: ready to implement now",
      "- Steps:",
      '  1. Open "Your addresses" and save a new one',
      '     - expect: the toast "Address saved" and the list holds "Address removed"',
      "",
    ].join("\n"),
  );
  const done = run("case-texts.mjs", "shop", "--repo", `../${path.basename(product)}`, "--ref", "main", "--path", "web");
  assert.equal(done.status, 0, done.out);
  assert.match(done.out, /^specs\/shop\/account\/addresses\/addresses\.md #1 TC-7 — missing: "Address removed"$/m);
  assert.match(done.out, /3 quoted text\(s\) checked .* at main \(web\); 1 not found/);
  assert.equal(run("case-texts.mjs", "shop").status, 1, "no --repo: a usage line");
});

test("plan:confirm: the cases kept out as not regression are one row; more than 5 cases entering ask why", () => {
  const ready = (n) => [`### ${n}. TC-${n} · Case ${n}`, `- Level: API — no screen · Tag: @regression · Role: customer · TMS: TC-${n}`, "- Route: api GET /api/x → 200 · id", "- Value: Core · Severity: Major · Priority: P1", `- Why: case TC-${n}`, "- Status: ready to implement now", "- Data: none"].join("\n");
  const text = ["# Shop — Cart", "- Ticket: SHOP-1", "## Test cases", ...[1, 2, 3, 4, 5, 6].map(ready)].join("\n");
  const plan = {
    plan: "specs/shop/shop/cart/cart.md",
    notNow: [
      { title: "TC-20 · The label reads Cart", ids: ["20"], line: "- TC-20 · The label reads Cart · TMS: TC-20 · Postponed since 2026-11-20 — not regression: a label's text", status: "postponed", reason: "not regression: a label's text" },
      { title: "TC-21 · The icon is blue", ids: ["21"], line: "- TC-21 · The icon is blue · TMS: TC-21 · Postponed since 2026-11-20 — not regression: a look", status: "postponed", reason: "not regression: a look" },
      { title: "TC-22 · An old browser", ids: ["22"], line: "- TC-22 · An old browser · TMS: TC-22 · Postponed since 2026-11-20 — P3, low value / low risk", status: "postponed", reason: "P3, low value / low risk" },
    ],
  };
  const shown = renderConfirm({ plan, text, existing: [] });
  assert.match(shown, /^\| 2 cases — TC-20, TC-21 \| not regression: a label's text; a look \|$/m);
  assert.match(shown, /^\| TC-22 · An old browser \| P3, low value \/ low risk \|$/m);
  assert.match(shown, /^Cases entering: 6 — <why each risk is in the regression scope/m);
});

test("plan:review: never reviewed is whole; --done writes the Review line and keeps the copy; a re-review names only what changed", (t) => {
  const { write, run, read } = home(t);
  const planText = (second) => ["# Account — Addresses", "- Ticket: none", "", "## Test cases", caseBlock(1, "TC-7 · Customer adds an address"), second, "## Not now", "", "## Change log", "- 2026-11-20 — new plan — cases affected: none, new plan", ""].join("\n");
  write(PLAN, planText(caseBlock(2, "TC-8 · Customer removes an address")));
  const never = run("plan-tools.mjs", "review", PLAN);
  assert.match(never.out, /never reviewed — the review is whole/);
  const done = run("plan-tools.mjs", "review", PLAN, "--done", "3 findings, each fixed or answered");
  assert.equal(done.status, 0, done.out);
  assert.match(read(PLAN).replace(/\r\n/g, "\n"), /^# Account — Addresses\n- Ticket: none\n- Review: independent \d{4}-\d{2}-\d{2} — 3 findings, each fixed or answered\n\n/);
  assert.match(run("plan-tools.mjs", "review", PLAN).out, /nothing changed since the review of \d{4}-\d{2}-\d{2} \(state\/reviews\/[^()]+\) — no re-review/);
  const reviewed = read(PLAN).replace(/\r\n/g, "\n");
  write(PLAN, reviewed.replace(caseBlock(2, "TC-8 · Customer removes an address"), caseBlock(2, "TC-9 · Customer edits an address")));
  const again = run("plan-tools.mjs", "review", PLAN);
  assert.match(again.out, /changed since: block\(s\) #2 \(new\), 1 block\(s\) taken out/, again.out);
  assert.match(again.out, /re-review of block\(s\) #2 \(new\), 1 block\(s\) taken out; the rest stands reviewed/);
  run("plan-tools.mjs", "review", PLAN, "--done", "1 finding, fixed");
  assert.match(read(PLAN), /- Review: independent \d{4}-\d{2}-\d{2} — re-review of block\(s\) #2 \(new\), 1 block\(s\) taken out — 1 finding, fixed\n/);
  assert.equal((read(PLAN).match(/^- Review:/gm) ?? []).length, 1);
});
