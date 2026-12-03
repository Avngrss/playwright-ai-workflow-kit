/**
 * The Python pack's hooks (scripts/pack/contracts.md §Hooks, packs/python/scripts/pack/python/hooks.mjs) — `npm run
 * kit:test`. In a small Python test home (core's scripts with the Python pack's beside them, as a home has them):
 * app:add writes the app's fixtures and the conftest of each of its test folders and keeps them on a second run;
 * spec:draft writes a plan block's skeleton the test list reads (title, case link, role, steps) and the gate fails as a
 * skeleton only, appends a second block in its role's class and refuses a title written already; api:types turns a
 * small local OpenAPI file into pydantic models that import and validate (in the venv of bin/test/python-home.mjs,
 * with datamodel-code-generator). Needs Python 3.11+; without it the Python sides skip and say so.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT, PACK, pytestVenv } from "./python-home.mjs";

const { pythonCommand } = await import(pathToFileURL(path.join(PACK, "scripts", "pack", "python", "reader.mjs")).href);
const python = pythonCommand(KIT);
const NO_PYTHON = python ? false : "no Python 3.11+ on this machine (set AQA_PYTHON)";

const MAP = fs
  .readFileSync(path.join(KIT, "specs", "project-map.md"), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/^\| default \| default-ui \|.*\n\| default \| default-api \|.*$/m, "| shop | shop-web | UI | `UI_BASE_URL` | — | |\n| shop | shop-api | API | `API_BASE_URL` | — | |")
  .replace(/^(<!-- case link <app>:.*-->)$/m, "$1\n- case link shop: https://tms.example/p/1/cases/{id}");

const PLAN = `# Checkout

## Test cases

### 1. TC-101 · Total includes delivery
- Level: UI — the total on this screen · Tag: @regression @smoke · Role: none · TMS: TC-101
- Route: intercept POST /api/orders → 201 · total · screen total=text
- Value: Core · Severity: Critical · Priority: P1
- Why: case TC-101
- Status: ready to implement now
- Data: API setup — a cart with two items
- Preconditions: a cart with two items
- Steps:
  1. Open the cart
  2. Pay; check the total
     - expect: the total shows 12.50
- Cleanup: none — the order is the test's own

### 2. A manager sees the refund button
- Level: UI — the button on this screen · Tag: @regression · Role: manager · TMS: —
- Route: no-request · screen refund=visible
- Value: Common · Severity: Major · Priority: P2
- Why: frequent scenario: refunds
- Status: ready to implement now
- Data: stand — any paid order
- Preconditions: a paid order
- Steps:
  1. Open the paid order
     - expect: the Refund button is shown
- Cleanup: none
`;

const made = [];
process.on("exit", () => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** A Python test home: core's scripts and the Python pack's, its src/ and root conftest, the map with the shop app. */
function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-python-hooks-"));
  made.push(dir);
  fs.cpSync(path.join(KIT, "scripts"), path.join(dir, "scripts"), { recursive: true });
  fs.cpSync(path.join(PACK, "scripts"), path.join(dir, "scripts"), { recursive: true });
  fs.cpSync(path.join(PACK, "src"), path.join(dir, "src"), { recursive: true });
  for (const file of ["conftest.py", "pyproject.toml"]) fs.copyFileSync(path.join(PACK, file), path.join(dir, file));
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  put("package.json", JSON.stringify({ name: "hooks-home", private: true, kit: { language: "python" } }));
  put("specs/project-map.md", MAP);
  put("specs/shop/orders/checkout/checkout.md", PLAN);
  const run = (script, ...args) => spawnSync(process.execPath, [path.join(dir, "scripts", ...script.split("/")), ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, AQA_BASE_BRANCH: "" } });
  return { dir, put, run, read: (file) => fs.readFileSync(path.join(dir, file), "utf8") };
}

test("app:add writes the app's fixtures and its test folders' conftests, and keeps them on a second run", () => {
  const { dir, run, read } = home();
  const first = run("agent/add-app.mjs", "shop");
  assert.equal(first.status, 0, first.stderr);
  const files = ["src/fixtures/shop/__init__.py", "src/fixtures/shop/data.py", "src/fixtures/shop/pages.py", "src/fixtures/shop/test.py", "tests/api/shop/conftest.py", "tests/ui/shop/conftest.py", "tests/e2e/shop/conftest.py"];
  for (const file of files) assert.match(first.stdout, new RegExp(`^\\+ ${file.replace(/\./g, "\\.")}$`, "m"));
  assert.match(read("src/fixtures/shop/test.py"), /^from src\.fixtures\.test import .*\bcase_links\b.*\bstep\b.*\btest\b/m);
  assert.match(read("tests/ui/shop/conftest.py"), /^from src\.fixtures\.shop\.data import \*.*\nfrom src\.fixtures\.shop\.pages import \*/m);
  fs.writeFileSync(path.join(dir, "src/fixtures/shop/pages.py"), "# mine\n");
  const second = run("agent/add-app.mjs", "shop");
  assert.match(second.stdout, /^= src\/fixtures\/shop\/pages\.py \(kept\)$/m);
  assert.equal(read("src/fixtures/shop/pages.py"), "# mine\n");
  assert.equal(run("agent/add-app.mjs", "cart").status, 1, "an app not in the map is refused by core");
});

test("spec:draft writes the block's skeleton: the list reads it, the gate fails it as a skeleton only; a role's block joins its class; a title written already is refused", { skip: NO_PYTHON }, () => {
  const { dir, run, read } = home();
  assert.equal(run("agent/spec-draft.mjs", "specs/shop/orders/checkout/checkout.md", "1").status, 1, "no fixtures of its own yet");
  assert.equal(run("agent/add-app.mjs", "shop").status, 0);
  const spec = "tests/ui/shop/orders/checkout/checkout_ui_test.py";
  const first = run("agent/spec-draft.mjs", "specs/shop/orders/checkout/checkout.md", "1");
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, new RegExp(`→ ${spec} \\(a new spec`));
  const second = run("agent/spec-draft.mjs", "specs/shop/orders/checkout/checkout.md", "2");
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /appended in its @describe class, as manager/);
  const text = read(spec);
  assert.match(text, /^from src\.fixtures\.shop\.test import case_links, describe, step, test, use$/m);
  assert.match(text, /^tms = case_links\(\)$/m);
  assert.match(text, /^    @test\("TC-101 · Total includes delivery", tag=\["@regression", "@smoke"\], annotation=tms\(101\)\)\n    def test_total_includes_delivery\(self\):/m);
  assert.match(text, /^        with step\("Open the cart"\):\n            # Route: intercept POST \/api\/orders.*\n            pass\n        with step\("Pay and verify the total"\):\n            # expect: the total shows 12\.50\n/m);
  assert.match(text, /^    @describe\("As manager"\)\n    @use\(role="manager"\)\n    class TestAsManager:/m);
  assert.doesNotMatch(text, /\bawait\b|=>|test\.step\(/);
  const parsed = spawnSync(python[0], [...python.slice(1), "-c", "import ast,sys; ast.parse(open(sys.argv[1], encoding='utf-8').read())", path.join(dir, spec)], { encoding: "utf8" });
  assert.equal(parsed.status, 0, parsed.stderr);

  const listed = spawnSync(process.execPath, [path.join(dir, "scripts", "pack", "cli.mjs"), "list", "--json"], { cwd: dir, encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  const entry = JSON.parse(listed.stdout).files.find((each) => each.file === spec);
  assert.deepEqual(
    entry.tests.map(({ title, role, cases, steps }) => ({ title, role, cases: cases.map(({ key }) => key), steps: steps.map((step) => step.title) })),
    [
      { title: "TC-101 · Total includes delivery", role: null, cases: ["101"], steps: ["Open the cart", "Pay and verify the total"] },
      { title: "A manager sees the refund button", role: "manager", cases: [], steps: ["Open the paid order and verify <…>"] },
    ],
  );

  const gate = spawnSync(process.execPath, [path.join(dir, "scripts", "gate", "check.mjs")], { cwd: dir, encoding: "utf8", env: { ...process.env, AQA_BASE_BRANCH: "" } });
  const findings = `${gate.stdout}${gate.stderr}`.split(/\r?\n/).filter((line) => line.startsWith("✗") && line.includes("checkout_ui_test.py"));
  assert.ok(findings.some((line) => /skeleton|Route:|checks nothing/.test(line)), `the gate names the skeleton:\n${findings.join("\n")}`);

  const again = run("agent/spec-draft.mjs", "specs/shop/orders/checkout/checkout.md", "1");
  assert.equal(again.status, 1);
  assert.match(again.stdout, /is written already — tests\/ui\/shop\/orders\/checkout\/checkout_ui_test\.py/);
});

test("api:types writes the app's pydantic models from a local OpenAPI file: they import and validate; a second run says unchanged", { skip: NO_PYTHON, timeout: 600_000 }, (t) => {
  const venv = pytestVenv(python);
  if (!venv.python) return t.skip(venv.why);
  const { dir, read } = home();
  const contract = {
    openapi: "3.0.3",
    info: { title: "shop", version: "1" },
    paths: { "/api/orders/{id}": { get: { responses: { 200: { description: "ok", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } } } }, query: { responses: {} } } },
    components: {
      schemas: {
        Order: { type: "object", required: ["id", "total", "lines"], properties: { id: { type: "string" }, total: { type: "number" }, lines: { type: "array", items: { $ref: "#/components/schemas/Line" } }, note: { type: "string", nullable: true } } },
        Line: { type: "object", required: ["sku", "count"], properties: { sku: { type: "string" }, count: { type: "integer" } } },
      },
    },
  };
  const hooks = pathToFileURL(path.join(dir, "scripts", "pack", "python", "hooks.mjs")).href;
  const code = `import { apiTypes } from ${JSON.stringify(hooks)}; const contract = ${JSON.stringify(contract)};
const missing = await apiTypes.prepare(); if (missing) { console.log(missing); process.exit(2); }
for (let i = 0; i < 2; i += 1) for (const line of await apiTypes.write({ app: "order-desk", address: "{API_BASE_URL}/openapi.json", contract })) console.log(line);`;
  const done = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: dir, encoding: "utf8", env: { ...process.env, AQA_PYTHON: venv.python } });
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const file = "src/api/clients/order_desk/contract.py";
  assert.match(done.stdout, new RegExp(`^order-desk: ${file} written \\(2 answer types\\)\\.$`, "m"));
  assert.match(done.stdout, new RegExp(`^order-desk: ${file} unchanged \\(2 answer types\\)\\.$`, "m"));
  assert.match(done.stdout, /^! order-desk: 1 operations left out — methods datamodel-code-generator does not read: query \(QUERY \/api\/orders\/\{id\}\)/m);
  assert.match(read(file), /^# Written by npm run api:types from \{API_BASE_URL\}\/openapi\.json — never edited by hand/);
  const check = `from src.api.clients.order_desk.contract import Order
from pydantic import ValidationError
order = Order.model_validate({"id": "7", "total": 12.5, "lines": [{"sku": "A1", "count": 2}]})
assert order.lines[0].count == 2
try:
    Order.model_validate({"id": "7", "lines": []})
    raise SystemExit("a missing total validated")
except ValidationError as error:
    assert "total" in str(error)
print("validated")`;
  const imported = spawnSync(venv.python, ["-c", check], { cwd: dir, encoding: "utf8" });
  assert.equal(imported.status, 0, imported.stderr);
  assert.match(imported.stdout, /validated/);
});
