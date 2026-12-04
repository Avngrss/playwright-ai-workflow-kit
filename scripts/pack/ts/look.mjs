/**
 * A look at a page for `npm run probe` and `npm run screen:requests` (scripts/pack/contracts.md §A look at a page):
 * Node Playwright's Chromium, headless, with the role's saved session — read-only, the result as data for core to
 * word and mask. Playwright is resolved from beside this file: the test home's node_modules.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const firstLine = (error) => String(error?.message ?? error).split("\n")[0];
const isCall = (request) => ["xhr", "fetch"].includes(request.resourceType());

export async function lookAt({ url, session, width = 1280, wait = null, count = [], texts = [], testIdAttribute = null, record = null }) {
  let chromium;
  try {
    ({ chromium } = require("@playwright/test"));
  } catch (error) {
    return { ok: false, error: `no @playwright/test in this test home (npm install) — ${firstLine(error)}` };
  }
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ storageState: session, ignoreHTTPSErrors: true, viewport: { width, height: 720 } });
    const page = await context.newPage();
    const waited = [];
    const recorded = [];
    const finished = new Set();
    const failed = new Map();
    page.on("response", (response) => {
      if (wait && isCall(response.request()) && response.url().includes(wait)) waited.push(response);
    });
    page.on("request", (request) => {
      if (record && isCall(request) && request.url().startsWith(record)) recorded.push(request);
    });
    page.on("requestfinished", (request) => finished.add(request));
    page.on("requestfailed", (request) => failed.set(request, request.failure()?.errorText ?? "no answer"));
    const main = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    for (const end = Date.now() + 30_000; wait && !waited.length && Date.now() < end; ) await page.waitForTimeout(100);
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});

    const result = { ok: true, url: page.url(), status: main ? main.status() : null, counts: [], texts: [], testIds: null, requests: [] };
    if (wait) result.wait = waited[0] ? { method: waited[0].request().method(), url: waited[0].url(), status: waited[0].status() } : null;
    for (const selector of count) {
      try {
        result.counts.push({ selector, count: await page.locator(selector).count() });
      } catch (error) {
        result.counts.push({ selector, error: firstLine(error) });
      }
    }
    for (const selector of texts) {
      try {
        result.texts.push({ selector, texts: await page.locator(selector).allInnerTexts() });
      } catch (error) {
        result.texts.push({ selector, error: firstLine(error) });
      }
    }
    if (testIdAttribute) {
      result.testIds = await page.evaluate((name) => [...document.querySelectorAll(`[${name}]`)].map((element) => ({ value: element.getAttribute(name), tag: element.tagName.toLowerCase() })), testIdAttribute);
    }
    for (const request of recorded) {
      let status = "pending";
      let body = "";
      if (failed.has(request)) status = `failed (${failed.get(request)})`;
      else if (finished.has(request)) {
        const response = await request.response();
        status = response?.status() ?? "no response";
        try {
          body = (await response?.text()) ?? "";
        } catch {
          body = "(not readable)";
        }
      }
      result.requests.push({ method: request.method(), url: request.url(), sent: request.postData() ?? null, status, body });
    }
    return result;
  } catch (error) {
    return { ok: false, error: firstLine(error) };
  } finally {
    await browser?.close();
  }
}
