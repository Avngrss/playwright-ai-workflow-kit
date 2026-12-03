/**
 * The TypeScript pack's product facts of a failure (src/reporting/product-change.ts) — `npm run kit:test`: a screen
 * text the run cannot find, gone from the product's source while the shown one is there → reworded, the commit named;
 * either text still in the source, or no source → nothing; a dialog open on the page at the failure, from Playwright's
 * error context. The Python pack's reading of the same is in bin/test/python/product_report_units_test.py.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { KIT } from "./python-home.mjs";

// The git commands of a test report to no listener of this machine: a global git config may send each command's
// trace2 events to a daemon (trace2.eventtarget, e.g. an AI-usage tracker) that reads the repository after the command
// ends — under load still holding the temp folder open when the test removes it (EBUSY on Windows).
for (const name of ["GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF"]) process.env[name] = "0";
/** Removes a temp folder. */
const tidy = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

const gitAt = (cwd) => (...args) => execFileSync("git", ["-c", "user.email=kit@example.com", "-c", "user.name=kit", ...args], { cwd, stdio: "pipe", encoding: "utf8" });

/** product-change.ts as Node strips its types, the app's product sources and the map stubbed. */
async function productChange(dir, sources) {
  fs.writeFileSync(path.join(dir, "app-wide.mjs"), `export const productSourcesOf = () => ${JSON.stringify(sources)};\n`);
  fs.writeFileSync(path.join(dir, "map-block.mjs"), "export const readMap = () => undefined;\n");
  const source = fs
    .readFileSync(path.join(KIT, "src", "reporting", "product-change.ts"), "utf8")
    .replace('from "../setup/app-wide";', 'from "./app-wide.mjs";')
    .replace('from "../setup/map-block";', 'from "./map-block.mjs";');
  fs.writeFileSync(path.join(dir, "product-change.mts"), source);
  return import(pathToFileURL(path.join(dir, "product-change.mts")).href);
}

test("a text reworded in the product: the expected gone from its source, the shown one there — the commit named", async (t) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "kit-reworded-")));
  t.after(() => tidy(dir));
  const product = path.join(dir, "web-shop");
  fs.mkdirSync(path.join(product, "src"), { recursive: true });
  const git = gitAt(product);
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(product, "src", "Title.tsx"), 'export const title = "Orders in Progress";\n');
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  fs.writeFileSync(path.join(product, "src", "Title.tsx"), 'export const title = "Orders in progress";\n');
  git("commit", "-q", "-am", "SHOP-12 Rename the order states");
  const sha = git("rev-parse", "--short", "HEAD").trim();

  const { rewordedInProduct } = await productChange(dir, [{ name: "web-shop", repo: product, folder: "src", ref: "main" }]);
  const message = 'Page title\nExpected: "Orders in Progress"\nReceived: "Orders in progress"';
  assert.deepEqual(rewordedInProduct(message, "shop"), { expected: "Orders in Progress", shown: "Orders in progress", commit: `${sha} SHOP-12 Rename the order states` });
  // The expected text still in the source, or the shown one not there: not reworded — the failure stays what it was.
  assert.equal(rewordedInProduct('Page title\nExpected: "Orders in progress"\nReceived: "Orders in Progress"', "shop"), undefined);
  assert.equal(rewordedInProduct('Page title\nExpected: "Orders in Progress"\nReceived: "Orders shipped"', "shop"), undefined);
  // A text the product never had (the test's typo): no commit took it out — not the product's change.
  assert.equal(rewordedInProduct('Page title\nExpected: "Orders in Progess"\nReceived: "Orders in progress"', "shop"), undefined);

  const none = await productChange(fs.mkdtempSync(path.join(dir, "none-")), []);
  assert.equal(none.rewordedInProduct(message, "shop"), undefined, "no product source: nothing");
});

test("a dialog open on the page at the failure, from the error context's snapshot", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-dialog-"));
  t.after(() => tidy(dir));
  const { openDialog } = await productChange(dir, []);
  const context = (yaml) => {
    const file = path.join(dir, `${Math.random().toString(36).slice(2)}.md`);
    fs.writeFileSync(file, `# Page snapshot\n\n\`\`\`yaml\n${yaml}\n\`\`\`\n`);
    return file;
  };
  assert.equal(openDialog(context('- main:\n  - heading "Wishlist" [level=1]\n  - dialog "Confirm removal":\n    - button "Remove"')), "Confirm removal");
  assert.equal(openDialog(context('- alertdialog:\n  - button "OK"')), "");
  assert.equal(openDialog(context('- main:\n  - heading "Wishlist" [level=1]')), undefined);
  assert.equal(openDialog(undefined), undefined);
});
