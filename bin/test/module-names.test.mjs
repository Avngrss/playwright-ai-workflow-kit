/**
 * A helper moved from one kit script to another stays reachable — `npm run kit:test`. For every script under
 * scripts/ that imports a sibling module, each top-level function or constant of that module the script still
 * uses must be declared in the script or imported into it: a helper moved out and left un-imported throws a
 * ReferenceError only when its line runs (verify's verdicts once called a `ran` that had moved to
 * spoil-reading.mjs), and `node --check` does not see it.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

const scripts = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);
    return entry.isDirectory() ? scripts(at) : entry.name.endsWith(".mjs") ? [at] : [];
  });

/** The code without comments and string/template contents — names inside them are not uses. */
function codeOf(text) {
  let out = "";
  let at = 0;
  // Each open template's brace depth inside `${…}` (0 = its own text): the code inside `${…}` is kept, the text is not.
  const templates = [];
  const regexMayStart = () => /(^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\btypeof|\bcase)\s*$/.test(out.slice(-40));
  while (at < text.length) {
    const char = text[at];
    const next = text[at + 1];
    if (templates.length && templates.at(-1) === 0) {
      if (char === "\\") at += 2;
      else if (char === "`") (templates.pop(), (out += "`"), (at += 1));
      else if (char === "$" && next === "{") ((templates[templates.length - 1] = 1), (out += "${"), (at += 2));
      else at += 1;
      continue;
    }
    if (char === "/" && next === "/") {
      while (at < text.length && text[at] !== "\n") at += 1;
    } else if (char === "/" && next === "*") {
      const end = text.indexOf("*/", at + 2);
      at = end < 0 ? text.length : end + 2;
      out += " ";
    } else if (char === '"' || char === "'") {
      at += 1;
      while (at < text.length && text[at] !== char && text[at] !== "\n") at += text[at] === "\\" ? 2 : 1;
      at += 1;
      out += char + char;
    } else if (char === "`") {
      templates.push(0);
      out += "`";
      at += 1;
    } else if (char === "/" && regexMayStart()) {
      let inClass = false;
      at += 1;
      while (at < text.length && text[at] !== "\n" && (inClass || text[at] !== "/")) {
        if (text[at] === "\\") at += 1;
        else if (text[at] === "[") inClass = true;
        else if (text[at] === "]") inClass = false;
        at += 1;
      }
      at += 1;
      out += "/./";
    } else {
      if (templates.length && char === "{") templates[templates.length - 1] += 1;
      if (templates.length && char === "}") templates[templates.length - 1] -= 1;
      out += char;
      at += 1;
    }
  }
  return out;
}

/** Top-level functions and constants of a module, exported or not. */
const topLevel = (text) => [...text.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map(([, name]) => name);

/** Every name the script binds anywhere: declarations, imports, parameters and destructuring (generously). */
function bound(code, name) {
  const n = name.replace(/\$/g, "\\$");
  return [
    new RegExp(`\\b(?:const|let|var|function\\*?|class)\\s+${n}\\b`),
    new RegExp(`\\b(?:const|let|var)\\s*[[{][^=;\n]*\\b${n}\\b[^=;\n]*[\\]}]\\s*=`),
    new RegExp(`\\bimport\\s*\\{[^}]*\\b${n}\\b[^}]*\\}`),
    new RegExp(`\\bimport\\s+${n}\\b`),
    new RegExp(`\\(\\s*[^()\n]*\\b${n}\\b[^()\n]*\\)\\s*=>`),
    new RegExp(`\\b${n}\\s*=>`),
    new RegExp(`\\bfunction\\*?\\s*[\\w$]*\\s*\\([^)\n]*\\b${n}\\b[^)\n]*\\)`),
    new RegExp(`\\bcatch\\s*\\(\\s*${n}\\s*\\)`),
    new RegExp(`\\bfor\\s*\\(\\s*(?:const|let|var)\\s*[[{]?[^;)\n]*\\b${n}\\b`),
  ].some((pattern) => pattern.test(code));
}

test("every helper a script uses from a sibling module is declared or imported there", () => {
  const missing = [];
  for (const file of scripts(path.join(ROOT, "scripts"))) {
    const text = fs.readFileSync(file, "utf8");
    const code = codeOf(text);
    const sources = [...text.matchAll(/^import\s[^;]*?from\s+"(\.{1,2}\/[^"]+\.mjs)"/gm)].map(([, from]) => path.resolve(path.dirname(file), from));
    for (const source of sources.filter((each) => fs.existsSync(each))) {
      for (const name of topLevel(fs.readFileSync(source, "utf8"))) {
        // A use: the name itself, not a property (`.name`), an object key (`name:`) or a shorthand-free part of another name.
        const used = new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])(?!\\s*:(?!:))`).test(code);
        if (used && !bound(code, name)) missing.push(`${path.relative(ROOT, file)} uses ${name} of ${path.relative(ROOT, source)} without importing it`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
