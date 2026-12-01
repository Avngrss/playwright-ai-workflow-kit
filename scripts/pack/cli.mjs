/**
 * The pack from the command line (scripts/pack/contracts.md).
 *
 *   npm run test:list                       the runner's own list of the tests, as before
 *   npm run test:list -- --json [<spec>…]   the test list contract as JSON — every spec, or the ones named
 */
import { loadPack } from "./index.mjs";

const [command, ...args] = process.argv.slice(2);
const pack = await loadPack();

if (command === "list" && args.includes("--json")) {
  const files = args.filter((arg) => arg !== "--json");
  process.stdout.write(`${JSON.stringify(pack.listTests(files.length ? { files } : {}), null, 2)}\n`);
} else if (command === "list") {
  process.exitCode = pack.printRunnerList(args);
} else {
  console.error("usage: node scripts/pack/cli.mjs list [--json] [<spec>…]");
  process.exitCode = 2;
}
