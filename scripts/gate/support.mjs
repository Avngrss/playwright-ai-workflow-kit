import fs from "node:fs";
import { at, read, registeredPlatforms } from "./context.mjs";

/** The map's own blocks: one ```auth / ```app-wide block per app. (The support code's wiring is the pack's: scripts/pack/ts/gate/support.mjs.) */

function checkMapBlocks(files, report) {
  // One ```auth / ```app-wide block per app: each `platform:` names an app the map lists, and no app
  // has two blocks of a kind (the second would be silently ignored).
  const map = at("specs", "project-map.md");
  if (!fs.existsSync(map)) return;
  const text = read(map).replace(/\r\n/g, "\n");
  const apps = registeredPlatforms();
  for (const kind of ["auth", "app-wide"]) {
    // A block of comments only is the template's example, not a block of an app.
    const owners = [...text.matchAll(new RegExp("```" + kind + "\\n([\\s\\S]*?)```", "g"))]
      .filter((m) => m[1].split("\n").some((line) => line.trim() && !line.trim().startsWith("#")))
      .map((m) => /^\s*platform:\s*(\S+)/m.exec(m[1])?.[1] ?? "(every app)");
    // From the first app on every block names its app, so a second app changes no block of the first.
    if (apps.length && owners.includes("(every app)")) report.fail(map, `a \`\`\`${kind} block without \`platform:\` — every block starts with platform: <app> (apps: ${apps.join(", ")})`);
    for (const owner of new Set(owners)) {
      if (owners.filter((other) => other === owner).length > 1) report.fail(map, `two \`\`\`${kind} blocks for ${owner} — keep one (a block per app, \`platform: <app>\`)`);
      if (owner !== "(every app)" && apps.length && !apps.includes(owner)) report.fail(map, `a \`\`\`${kind} block names app '${owner}', which §Apps and services does not list (apps: ${apps.join(", ")})`);
    }
  }
  // `sign-in like: <app>` borrows that app's own ```auth block — it must exist and the chain must end.
  const authBlocks = [...text.matchAll(/```auth\n([\s\S]*?)```/g)].map((m) => ({ owner: /^\s*platform:\s*(\S+)/m.exec(m[1])?.[1], like: /^\s*sign-in like:\s*(\S+)/m.exec(m[1])?.[1] }));
  for (const block of authBlocks.filter((entry) => entry.like)) {
    const chain = [block.owner];
    for (let next = block.like; next; next = authBlocks.find((entry) => entry.owner === next)?.like) {
      if (chain.includes(next)) {
        report.fail(map, `\`sign-in like:\` goes round in a circle (${[...chain, next].join(" → ")}) — one app writes the sign-in, the others point to it`);
        break;
      }
      if (!authBlocks.some((entry) => entry.owner === next)) {
        report.fail(map, `the \`\`\`auth block of ${block.owner ?? "(every app)"} signs in like '${next}', which has no \`\`\`auth block with \`platform: ${next}\``);
        break;
      }
      chain.push(next);
    }
  }
}

export const supportRules = [checkMapBlocks];
