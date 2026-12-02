/**
 * The active language pack from the command line (scripts/pack/contracts.md) — the npm scripts that are the
 * runner's or the language's own come here, so their names stay the same in every language.
 *
 *   npm run test:list                       the runner's own list of the tests, as before
 *   npm run test:list -- --json [<spec>…]   the test list contract as JSON — every spec, or the ones named
 *   npm run typecheck                       the language's type check (TypeScript: tsc --noEmit)
 *   npm run browsers:install[:all]          the browser the tests need · every browser
 *   npm run data:sweep                      put back what earlier runs left (the undo journal, then AQA-marked leftovers)
 */
import { loadPack } from "./index.mjs";

const [command, ...args] = process.argv.slice(2);
const pack = await loadPack();

if (command === "list" && args.includes("--json")) {
  const files = args.filter((arg) => arg !== "--json");
  process.stdout.write(`${JSON.stringify(pack.listTests(files.length ? { files } : {}), null, 2)}\n`);
} else if (command === "list") {
  process.exitCode = pack.printRunnerList(args);
} else if (command === "typecheck") {
  process.exitCode = pack.typecheck(args);
} else if (command === "browsers") {
  process.exitCode = pack.installBrowsers({ all: args.includes("--all"), extra: args.filter((arg) => arg !== "--all") });
} else if (command === "sweep") {
  process.exitCode = pack.dataSweep(args);
} else {
  console.error("usage: node scripts/pack/cli.mjs list [--json] [<spec>…] | typecheck | browsers [--all] | sweep");
  process.exitCode = 2;
}
