/**
 * Writes each app's API types from its contract — the Docs cell of the app's API row in
 * specs/project-map.md §Apps and services (`{API_BASE_URL}/swagger.json`, .env names in braces). Core reads the
 * map and the contract (OpenAPI 3 only); the language pack writes the types (`pack.apiTypes`,
 * scripts/pack/contracts.md §Hooks — for TypeScript src/api/clients/<app>/contract.client.ts, agents/rules/api.md
 * §Response schemas). Run again when the API changes; `npm run typecheck` then names every client and test to
 * update. A contract that cannot be read leaves the app's file as it was.
 *
 *   npm run api:types              every app whose API row names a contract
 *   npm run api:types -- <app>     one app
 */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { loadPack } from "../pack/index.mjs";

dotenv.config({ quiet: true });
const root = process.cwd();
const only = process.argv[2];
const mapFile = path.join(root, "specs", "project-map.md");
const map = fs.existsSync(mapFile) ? fs.readFileSync(mapFile, "utf8").replace(/\r\n/g, "\n") : "";
const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(map)?.[1] ?? "";

// The API rows whose Docs cell names a contract (in backticks or plain).
const apps = section
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .flatMap((row) => {
    const [app, , kind, , docs = ""] = row.split("|").slice(1).map((cell) => cell.trim());
    const address = /`([^`]+)`/.exec(docs)?.[1] ?? /(?:https?:\/\/|\{[A-Z0-9_]+\})\S+/.exec(docs)?.[0];
    return /^api\b/i.test(kind ?? "") && address && (!only || app === only) ? [{ app, address }] : [];
  });

if (!apps.length) {
  const which = only ? `The API row of "${only}" names no contract` : "No API row of specs/project-map.md §Apps and services names a contract";
  console.log(`${which} in its Docs column (\`{API_BASE_URL}/swagger.json\`) — the clients keep their hand-written types.`);
  process.exit(only ? 1 : 0);
}

const { apiTypes } = await loadPack(root);
const missing = await apiTypes.prepare();
if (missing) {
  console.error(missing);
  process.exit(1);
}

let failed = 0;
for (const { app, address } of apps) {
  const file = apiTypes.fileOf(app);
  const before = fs.existsSync(path.join(root, file));
  try {
    const unset = [...address.matchAll(/\{([A-Z0-9_]+)\}/g)].map(([, name]) => name).filter((name) => !process.env[name]?.trim());
    if (unset.length) throw new Error(`${unset.join(", ")} not set in .env`);
    const url = address.replace(/\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name].trim().replace(/\/+$/, ""));
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`it answered ${response.status}`);
    const contract = await response.json().catch(() => {
      throw new Error("it is not JSON");
    });
    if (!/^3\./.test(String(contract.openapi ?? ""))) throw new Error(`it is not OpenAPI 3 (${contract.swagger ? `Swagger ${contract.swagger}` : "no openapi version"})`);
    for (const line of await apiTypes.write({ app, address, contract })) console.log(line);
  } catch (error) {
    failed += 1;
    const reason = error.cause?.code ? `${error.message} (${error.cause.code})` : error.message;
    console.error(`${app}: the contract ${address} could not be read — ${reason}; ${before ? `${file} stays as it was` : "the clients keep their hand-written types"}.`);
  }
}
process.exit(failed ? 1 : 0);
