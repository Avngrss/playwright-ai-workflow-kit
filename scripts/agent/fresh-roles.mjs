/**
 * `npm run verify -- … --fresh-role <role…>` (the verify skill §3): a further role's saved sign-in moved aside, so the
 * run signs it in anew, and put back when the run did not. The file names are both packs' (src/setup/auth/state.ts,
 * state.py): `state/<app>.<role>.<host>.session.json`, `….api.json`, `….refresh.json`; a refusal `….failed.json` is
 * never moved (it stays paused). Moved to `<file>.aside` — never deleted; an older `.aside` is kept as
 * `<file>.aside-<its date>`. After the run (also when it fails, is cut off or the process exits early): a file the run
 * did not write again, with no refusal written meanwhile, gets its `.aside` back; one written again keeps its old copy aside.
 */
import fs from "node:fs";
import path from "node:path";

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let asideNow = null;
let stateDir = null;

/**
 * The role's refusal file as it is now (its time and text), or null. Compared with the copy taken when the files moved
 * aside, not with a clock: a file system's times can be coarser than Date.now(), so a refusal written right after the
 * move may carry an earlier time.
 */
function refusalOf(dir, app, role, host) {
  const failed = path.join(dir, `${app}.${role}.${host}.failed.json`);
  if (!fs.existsSync(failed)) return null;
  return { mtimeMs: fs.statSync(failed).mtimeMs, text: fs.readFileSync(failed, "utf8") };
}

/** Each role's session, api and refresh files of the apps (any host) → <file>.aside. What moved, what was kept, the roles with none. */
export function moveAside(root, apps, roles) {
  stateDir = path.join(root, "state");
  const names = fs.existsSync(stateDir) ? fs.readdirSync(stateDir) : [];
  const moved = [];
  const kept = [];
  for (const app of apps)
    for (const role of roles) {
      const own = new RegExp(`^${escaped(app)}\\.${escaped(role)}\\.(.+)\\.(session|api|refresh)\\.json$`);
      for (const name of names.filter((each) => own.test(each))) {
        const aside = path.join(stateDir, `${name}.aside`);
        if (fs.existsSync(aside)) {
          const older = `${name}.aside-${new Date(fs.statSync(aside).mtimeMs).toISOString().slice(0, 16).replace(/\D/g, "")}`;
          fs.renameSync(aside, path.join(stateDir, older));
          kept.push(`state/${older}`);
        }
        fs.renameSync(path.join(stateDir, name), aside);
        const host = own.exec(name)[1];
        moved.push({ app, role, name, host, refusal: refusalOf(stateDir, app, role, host) });
      }
    }
  asideNow = moved;
  return { roles, moved: moved.map(({ name }) => `state/${name}`), kept, none: roles.filter((role) => !moved.some((each) => each.role === role)) };
}

/** After the run: what was signed in anew, and what came back from aside. Safe to call again (then a no-op). */
export function settleAside() {
  if (!asideNow) return {};
  const renewed = [];
  const back = [];
  for (const { app, role, name, host, refusal } of asideNow) {
    const file = path.join(stateDir, name);
    const now = refusalOf(stateDir, app, role, host);
    const refused = now !== null && (refusal === null || now.mtimeMs !== refusal.mtimeMs || now.text !== refusal.text);
    if (fs.existsSync(file)) renewed.push(`state/${name}`);
    else if (!refused && fs.existsSync(`${file}.aside`)) {
      fs.renameSync(`${file}.aside`, file);
      back.push(`state/${name}`);
    }
  }
  asideNow = null;
  return { renewed, back };
}

// A process that ends any way — a stop, a wrong exit, an interrupt (the caller's signal handler exits) — settles first.
process.on("exit", () => settleAside());
