import fs from "node:fs";
import { at, read } from "./context.mjs";

/**
 * Warnings, never failures: smells a reviewer weighs. Sizes, readability and the language's own tuned files are the
 * pack's advice (scripts/pack/ts/gate/advice.mjs).
 */

// The files a project tunes (allurerc.mjs, playwright.config.ts) are not brought in with the template's
// fixes — a test home made before a fix gets its one line from here. The report's config is read by every language.
function adviseTunedFiles(_files, report) {
  const allurerc = at("allurerc.mjs");
  if (fs.existsSync(allurerc) && !read(allurerc).includes("report-categories.mjs")) {
    report.warn(allurerc, 'the report sorts no failure by its likely cause — add import { categories } from "./scripts/report/report-categories.mjs" and categories, to the exported config');
  }
}

export const adviceRules = [adviseTunedFiles];
