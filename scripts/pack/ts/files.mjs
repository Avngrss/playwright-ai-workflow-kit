import path from "node:path";
import { at, listFiles } from "../../gate/context.mjs";

/**
 * The TypeScript pack's source files by kind (scripts/pack/contracts.md, `sourceGroups`): what its gate rules read —
 * specs, Page Objects, components, clients, support code — and which app a file of src/ belongs to.
 */

/** The suite's files by kind — the groups the rules name ("specs", "uiModels", "testCode", …). */
export function collectFiles() {
  const specs = (layer) => listFiles(at("tests", layer), (file) => file.endsWith(".spec.ts"));
  const code = (...dir) => listFiles(at("src", ...dir), (file) => file.endsWith(".ts"));
  const [ui, api, e2e, smoke] = ["ui", "api", "e2e", "smoke"].map(specs);
  const [pages, components, clients] = [code("pages"), code("components"), code("api", "clients")];
  const support = code();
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
    testCode: [...ui, ...api, ...e2e, ...smoke, ...support],
  };
}

// Support-code folders split by app (agents/rules/00-project-map.md): <kind>/<app>/….
export const PER_APP_KINDS = [["fixtures"], ["pages"], ["components"], ["api", "clients"], ["data", "builders"], ["data", "datasets"], ["data", "generators"], ["assertions"], ["setup"]];

/** The app a file or folder belongs to — by its place under tests/<layer>/<app>/ or src/<kind>/<app>/ — or undefined for shared code. */
export function appOfPath(file, apps) {
  const testsPart = path.relative(at("tests"), file).split(path.sep);
  if (!testsPart[0].startsWith("..") && testsPart.length > 2 && apps.includes(testsPart[1])) return testsPart[1];
  const parts = path.relative(at("src"), file).split(path.sep);
  if (parts[0].startsWith("..")) return undefined;
  // setup/auth/ is the template's universal login, shared by every app (even one called "auth").
  if (parts[0] === "setup" && parts[1] === "auth") return undefined;
  for (const kind of PER_APP_KINDS) {
    const app = parts[kind.length];
    if (kind.every((segment, index) => parts[index] === segment) && parts.length > kind.length + 1 && apps.includes(app)) return app;
  }
  return undefined;
}
