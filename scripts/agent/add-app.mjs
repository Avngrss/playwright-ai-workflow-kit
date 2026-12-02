/**
 * Gives an app of the map its own fixtures — for TypeScript src/fixtures/<app>/data.fixture.ts (its data and bound
 * clients), pages.fixture.ts (its Page Objects) and test.ts, the `test` its specs import. They sit on top of the
 * shared chain, so another app's tests never see them and a mistake in them never stops another app's tests from
 * loading. Core checks the app is in the map; the language pack writes the files (`pack.addApp`,
 * scripts/pack/contracts.md §Hooks). The setup skill runs it when it sets an app up; a file that exists is left as
 * it is, and no other app's file is touched.
 *
 *   npm run app:add -- <app>
 */
import fs from "node:fs";
import path from "node:path";
import { loadPack } from "../pack/index.mjs";

const app = process.argv[2];
const root = process.cwd();

if (!app || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(app)) {
  console.error("Name the app as the map's Platform column does (kebab-case): npm run app:add -- <app>");
  process.exit(1);
}

const map = fs.existsSync(path.join(root, "specs", "project-map.md")) ? fs.readFileSync(path.join(root, "specs", "project-map.md"), "utf8").replace(/\r\n/g, "\n") : "";
const section = /^## Apps and services\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(map)?.[1] ?? "";
const listed = section.split("\n").filter((line) => line.startsWith("|")).map((line) => line.split("|")[1]?.trim());
if (!listed.includes(app)) {
  console.error(`App "${app}" is not in specs/project-map.md §Apps and services — add its rows there first (Platform: ${app})`);
  process.exit(1);
}

for (const line of (await loadPack(root)).addApp(app)) console.log(line);
