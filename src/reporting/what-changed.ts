import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * What moved under a red test since its app's last green run — the TypeScript pack's side of core's
 * scripts/report/what-moved.mjs (scripts/pack/contracts.md §What moved): the needles taken out of Playwright's own
 * error text — the texts, test ids and API paths the failure names — searched by core in the product's sources and
 * the test's own files. Only a run that looked at the product (test:regression → reports/product-since.json) has an
 * answer; any other run, and an app with no `product source:` line, has none, and the failure keeps its cause's verdict.
 * Self-contained (Node's own modules only): bin/test/drift.test.mjs loads it as Node strips its types.
 */

export interface Needles {
  texts: string[];
  testIds: string[];
  apiPaths: string[];
}

/** What moved, as core gives it (`moved` of scripts/report/what-moved.mjs). */
export interface WhatChanged {
  /** The day of the last green run (or the day the look started from). */
  since: string;
  sources: string[];
  /** The test, its plan or what its spec imports changed since then. */
  test: { commit: string | null; local: boolean; files: string[] } | null;
  /** A commit in the product added or removed what the failure names. */
  product: { ticket: string | null; commit: string; subject: string; date: string; at?: string; repo: string; files: string[]; needle: string } | null;
  /** The failure named something to look for in the product. */
  searched: boolean;
  /** The change that explains it is not on the stand: merged after the build the stand serves (its tickets). */
  standOlder?: { built: string; tickets: string[]; by: "test" | "product" };
}

const ROLES = new Set(["alert", "alertdialog", "button", "cell", "checkbox", "columnheader", "combobox", "dialog", "grid", "heading", "img", "link", "list", "listitem", "main", "menu", "menuitem", "navigation", "option", "radio", "region", "row", "rowheader", "tab", "table", "tablist", "tabpanel", "textbox", "tooltip", "true", "false", "visible", "hidden", "attached"]);
const ANSI = /\u001b\[[0-9;]*m/g;
// The readable message's lines that name what the failure looked for (readable-error.ts: the same words in both packs),
// and the raw error's call log line of the locator it waited for (the readable text drops the locator of a check).
const NAMING = /^(?:Element|Expected|Received)(?: string)?:/;
const WAITED_FOR = /^\s*-\s*waiting for\b/;
const QUOTED = /'((?:[^'\\]|\\.)+)'|"((?:[^"\\]|\\.)+)"/g;
const TEST_ID = /(?:getByTestId|get_by_test_id)\(\s*(?:'((?:[^'\\]|\\.)+)'|"((?:[^"\\]|\\.)+)")|\[data-test[\w-]*=["']?([^"'\]]+)["']?\]/g;
// An API path the failure names: a request with its method, a path that answered, anything under /api/.
const API = [/\b(?:GET|POST|PUT|PATCH|DELETE|HEAD) (\/[^\s"'?#)]+)/g, /(?:^|\s)(\/[^\s"'?#)]+) answered \d{3}\b/gm, /(\/api\/[^\s"'?#)]+)/g];

const plainText = (text: string): boolean => text.length >= 3 && !ROLES.has(text.toLowerCase()) && !/[[\]=#>*{}]/.test(text) && !/^\d+$/.test(text) && !/^https?:/.test(text) && !/^\//.test(text);

/**
 * The needles of a failure, from its readable message (readable-error.ts) and its raw error: the quoted texts on the
 * Element / Expected / Received lines and on the call log's "waiting for" line, the test ids its locator names, the API
 * paths the message names (a request the action sent, a path that answered).
 */
export function needlesOf(readable: string, raw = ""): Needles {
  const lines = [...readable.split("\n").filter((line) => NAMING.test(line)), ...raw.replace(ANSI, "").split("\n").filter((line) => WAITED_FOR.test(line))];
  const testIds = [...new Set(lines.flatMap((line) => [...line.matchAll(TEST_ID)].map(([, single, double, css]) => (single ?? double ?? css).trim())))];
  const quoted = lines.flatMap((line) => [...line.replace(TEST_ID, "").matchAll(QUOTED)].map(([, single, double]) => (single ?? double).trim()));
  const texts = [...new Set(quoted)].filter((text) => plainText(text) && !testIds.includes(text));
  const apiPaths = [...new Set(API.flatMap((pattern) => [...readable.matchAll(pattern)].map(([, address]) => address.replace(/[.,;:]+$/, ""))))].filter((each) => /[a-z]/i.test(each) && !/\.(?:ts|py|js|md)$/.test(each));
  return { texts, testIds, apiPaths };
}

/**
 * What moved under one red test, from core (scripts/report/what-moved.mjs, loaded from the test home): undefined when
 * the run did not look at the product (no AQA_PRODUCT_SINCE — any run but test:regression), its app has no
 * source read, or core is not there.
 */
export async function whatChangedOf({ home, app, file, plan, imports, readable, raw }: { home: string; app: string; file: string; plan?: string; imports?: string[]; readable: string; raw: string }): Promise<WhatChanged | undefined> {
  const core = path.join(home, "scripts", "report", "what-moved.mjs");
  const since = process.env.AQA_PRODUCT_SINCE;
  if (!since || !fs.existsSync(core) || !fs.existsSync(since)) return undefined;
  try {
    const { whatMovedOfRun, withSpecFacts } = (await import(pathToFileURL(core).href)) as {
      whatMovedOfRun: (home: string, tests: unknown[]) => Array<{ id: string; moved: WhatChanged | null }>;
      withSpecFacts: (home: string, tests: unknown[]) => Promise<unknown[]>;
    };
    const test = { id: file, app, file: path.relative(home, file).split(path.sep).join("/"), ...(plan !== undefined ? { plan } : {}), ...(imports ? { imports } : {}), needles: needlesOf(readable, raw) };
    const [answer] = whatMovedOfRun(home, await withSpecFacts(home, [test]));
    return answer?.moved ?? undefined;
  } catch {
    return undefined;
  }
}
