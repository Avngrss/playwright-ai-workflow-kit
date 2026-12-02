import fs from "node:fs";
import path from "node:path";
import { core } from "./core.mjs";

const { at, listFiles } = await core("gate/context.mjs");

/**
 * The Python pack's source files by kind (scripts/pack/contracts.md, `sourceGroups`): what its gate rules read —
 * specs (tests/<layer>/…/*_test.py), Page Objects, components, clients, support code under src/, the conftests.
 */

const isSpec = (file) => /_test\.py$/.test(file);

/** The suite's files by kind — the groups the rules name ("specs", "uiModels", "testCode", …). */
export function collectFiles() {
  const specs = (layer) => listFiles(at("tests", layer), isSpec);
  const code = (...dir) => listFiles(at("src", ...dir), (file) => file.endsWith(".py"));
  const [ui, api, e2e, smoke] = ["ui", "api", "e2e", "smoke"].map(specs);
  const [pages, components, clients] = [code("pages"), code("components"), code("api", "clients")];
  const support = code();
  const conftests = [...listFiles(at("tests"), (file) => /(?:^|[\\/])conftest\.py$/.test(file)), ...(fs.existsSync(at("conftest.py")) ? [at("conftest.py")] : [])];
  return {
    ui,
    api,
    e2e,
    smoke,
    specs: [...ui, ...api, ...e2e, ...smoke],
    pages,
    components,
    clients,
    uiModels: [...pages, ...components],
    support,
    conftests,
    testCode: [...ui, ...api, ...e2e, ...smoke, ...support],
  };
}

// Support-code folders split by app (agents/rules/00-project-map.md): <kind>/<app_snake>/….
export const PER_APP_KINDS = [["fixtures"], ["pages"], ["components"], ["api", "clients"], ["data", "builders"], ["data", "datasets"], ["data", "generators"], ["assertions"], ["setup"]];

/** An app's folder under src/: its slug in snake_case (`order-desk` → `order_desk`) — Python imports need identifiers. */
export const snakeOf = (app) => app.replace(/-/g, "_");

/** The app a file or folder belongs to — by its place under tests/<layer>/<app>/ or src/<kind>/<app_snake>/ — or undefined for shared code. */
export function appOfPath(file, apps) {
  const testsPart = path.relative(at("tests"), file).split(path.sep);
  if (!testsPart[0].startsWith("..") && testsPart.length > 2 && apps.includes(testsPart[1])) return testsPart[1];
  const parts = path.relative(at("src"), file).split(path.sep);
  if (parts[0].startsWith("..")) return undefined;
  // setup/auth/ is the template's universal login, shared by every app (even one called "auth").
  if (parts[0] === "setup" && parts[1] === "auth") return undefined;
  for (const kind of PER_APP_KINDS) {
    const app = apps.find((slug) => snakeOf(slug) === parts[kind.length]);
    if (kind.every((segment, index) => parts[index] === segment) && parts.length > kind.length + 1 && app) return app;
  }
  return undefined;
}
