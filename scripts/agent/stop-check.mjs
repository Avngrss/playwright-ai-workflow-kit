/**
 * The stop check — each agent's stop hook (`.claude/settings.json` Stop, `.cursor/hooks.json` stop, written by
 * `npm run agents:sync` from agents/hooks.json). Before the agent ends its turn it looks for what a rule asks and
 * an agent can skip: the automatic heal a red verify of fresh specs still owes (reports/verify-state.json, the
 * verify skill §5) and the gate's conventions on the work in the tree (scripts/gate/check.mjs — the plan's owners,
 * routes, a copy of agents/ edited by hand …; not tsc, verify runs it) — a failure in a file the agent changed: one
 * in a file it did not is the tree's from before, named but not sent back. Found → the agent is sent back once with
 * what to do; its next stop goes through. A stop whose last message asks the user something (Claude Code passes
 * that message) goes through at once — the check comes after the answer. A tree unchanged since the last check is
 * never reported twice. Any error of its own → silent: the hook never stands in the agent's way.
 *
 *   node scripts/agent/stop-check.mjs --agent claude|cursor|copilot     the hook's JSON on stdin
 *
 * Claude Code: exit 2, the message on stderr. Cursor: {"followup_message": "…"} on stdout. Copilot (agentStop):
 * {"decision": "block", "reason": "…"} on stdout. Cursor and Copilot also run Claude Code's hooks
 * (.claude/settings.json): called as claude with another agent's input — Cursor's fields, or, with Copilot chosen,
 * none of the fields Claude Code always sends — it leaves the stop to that agent's own hook; a second run while one
 * is checking stays silent. Each run leaves one line in reports/stop-check.log — which agent, what it found — the
 * last 50 kept.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STATE = path.join(ROOT, "reports", "verify-state.json");
const SEEN = path.join(ROOT, "reports", "stop-check.json");
const LOG = path.join(ROOT, "reports", "stop-check.log");
const LOCK = path.join(ROOT, "reports", "stop-check.lock");
// The folders an agent's work lands in — the language pack's source folders (`pack.sourceDirs`: tests/ and src/ for
// TypeScript) and the agents' copies too: one edited by hand is the agent's to undo. A pack that fails to load never
// stops the check: its folders are then the usual tests/ and src/ (and its gate, a failure of its own, finds nothing).
const SOURCE_DIRS = await import(pathToFileURL(path.join(ROOT, "scripts", "pack", "index.mjs")).href)
  .then(({ loadPack }) => loadPack(ROOT))
  .then((pack) => (Array.isArray(pack.sourceDirs) && pack.sourceDirs.length ? pack.sourceDirs : ["tests", "src"]))
  .catch(() => ["tests", "src"]);
const WORK = [...new Set(["specs", ...SOURCE_DIRS, "agents", "scripts", ".cursor", ".claude"])];
const agent = process.argv[process.argv.indexOf("--agent") + 1];

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};
const lines = (args) => {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return result.status === 0 ? result.stdout.split("\n").filter(Boolean) : null;
};

/** The hook's input: Claude Code { stop_hook_active }, Cursor { status, loop_count }. */
function hookInput() {
  try {
    return JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

/**
 * The agent's last message asks the user something: a line ending in "?" among its last lines (a confirm's question
 * stands above its numbered answers; markdown around it aside). Claude Code passes that message; without it, no.
 */
function asksTheUser(hook) {
  const text = typeof hook.last_assistant_message === "string" ? hook.last_assistant_message : "";
  return text
    .trim()
    .split("\n")
    .slice(-12)
    .some((line) => /\?$/.test(line.replace(/[\s`*_)]+$/, "")));
}

/** A stop right after the hook sent the agent back, or one the person cut short, goes through. */
function secondTry(hook) {
  if (agent === "cursor") return (hook.loop_count ?? 0) > 0 || (hook.status !== undefined && hook.status !== "completed");
  return hook.stop_hook_active === true || hook.stopHookActive === true;
}

/** Claude Code's hook run by another agent: Cursor's fields, or — Copilot chosen — none of those Claude Code always sends. */
function anotherAgentsRun(hook) {
  if ("cursor_version" in hook || "conversation_id" in hook) return "Cursor";
  const chosen = readJson(path.join(ROOT, "agents", "agents.json"))?.agents ?? [];
  return chosen.includes("copilot") && !("permission_mode" in hook) && !("last_assistant_message" in hook) ? "Copilot" : undefined;
}

/** The work in the tree: the files changed against HEAD (new ones too) under WORK, and one fingerprint of them and the verify state. */
function workNow() {
  const changed = lines(["diff", "--name-only", "--relative", "HEAD", "--", ...WORK]);
  const added = lines(["ls-files", "--others", "--exclude-standard", "--", ...WORK]);
  if (!changed || !added) return null;
  const files = [...new Set([...changed, ...added])].sort();
  const stamp = (file) => {
    try {
      const stat = fs.statSync(path.join(ROOT, file));
      return `${stat.size}:${stat.mtimeMs}`;
    } catch {
      return "gone";
    }
  };
  const fingerprint = createHash("sha256")
    .update([...files.map((file) => `${file} ${stamp(file)}`), `state ${stamp(path.relative(ROOT, STATE))}`].join("\n"))
    .digest("hex");
  return { files, fingerprint };
}

function findingsOf(work) {
  const findings = [];
  const state = readJson(STATE);
  if (state?.healOwed) {
    findings.push(`the automatic heal after a fresh implement is owed (the verify skill §5, §8): ${state.red.join(" ")} — heal, then \`npm run verify\` again on them`);
  }
  let elsewhere = 0;
  if (work.files.length) {
    const gate = spawnSync(process.execPath, [path.join(ROOT, "scripts", "gate", "check.mjs")], { cwd: ROOT, encoding: "utf8" });
    const failures = (gate.stdout ?? "").split("\n").filter((line) => line.startsWith("✗ ")).map((line) => line.slice(2));
    // A failure names its file first ("<file> — <what>"): only those the agent changed are its own now.
    const own = failures.filter((failure) => work.files.includes(failure.split(" — ")[0]));
    elsewhere = failures.length - own.length;
    if (own.length) {
      const shown = own.slice(0, 8).map((failure) => `  - ${failure}`);
      const more = own.length > shown.length ? `\n  … ${own.length - shown.length} more: npm run qa:gate` : "";
      const before = elsewhere ? `\n  (${elsewhere} more in files you did not change — the tree's from before, not yours now)` : "";
      findings.push(`qa:gate fails in the files you changed (${own.length}):\n${shown.join("\n")}${more}${before}`);
    }
  }
  return { findings, elsewhere };
}

/** One line per run in reports/stop-check.log, the last 50 kept. */
function note(hook, outcome) {
  try {
    const keep = fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").split("\n").filter(Boolean).slice(-49) : [];
    keep.push(`${new Date().toISOString()} --agent ${agent} · input: ${Object.keys(hook).sort().join(",") || "none"} · ${outcome}`);
    fs.writeFileSync(LOG, `${keep.join("\n")}\n`);
  } catch {
    // The log never stops the check.
  }
}

/** One check at a time: a run that finds another one checking (a lock younger than a minute) stays silent. */
function locked() {
  try {
    fs.writeFileSync(LOCK, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    try {
      if (Date.now() - fs.statSync(LOCK).mtimeMs > 60_000) {
        fs.writeFileSync(LOCK, String(process.pid));
        return true;
      }
    } catch {
      // Gone in between: the other run finished.
    }
    return false;
  }
}

function main() {
  const hook = hookInput();
  fs.mkdirSync(path.dirname(SEEN), { recursive: true });
  if (!["claude", "cursor", "copilot"].includes(agent)) return note(hook, "no --agent claude|cursor|copilot");
  const other = agent === "claude" && anotherAgentsRun(hook);
  if (other) return note(hook, `skipped — ${other} runs its own stop hook`);
  if (secondTry(hook)) return note(hook, "let through — the second stop");
  if (asksTheUser(hook)) return note(hook, "let through — the agent asks the user; the check comes after the answer");
  if (!locked()) return note(hook, "skipped — another check is running");
  try {
    check(hook);
  } finally {
    fs.rmSync(LOCK, { force: true });
  }
}

function check(hook) {
  const work = workNow();
  if (!work) return note(hook, "no git — nothing checked");
  // The same tree as at the last check: what it found was said then.
  if (readJson(SEEN)?.fingerprint === work.fingerprint) return note(hook, "silent — nothing changed since the last check");
  const { findings, elsewhere } = findingsOf(work);
  fs.writeFileSync(SEEN, `${JSON.stringify({ at: new Date().toISOString(), fingerprint: work.fingerprint, findings: findings.length })}\n`);
  const before = elsewhere ? ` (${elsewhere} gate failure(s) in files the agent did not change)` : "";
  note(hook, findings.length ? `sent back — ${findings.length} finding(s)${before}` : `clean — ${work.files.length} changed file(s) checked${before}`);
  if (!findings.length) return;
  const message = [
    "Before you stop — the kit's stop check found:",
    ...findings.map((finding) => `- ${finding}`),
    "Do it now, then stop. Stopped for a question the user must answer first → ask it and stop again.",
  ].join("\n");
  if (agent === "cursor") process.stdout.write(JSON.stringify({ followup_message: message }));
  else if (agent === "copilot") process.stdout.write(JSON.stringify({ decision: "block", reason: message }));
  else {
    process.stderr.write(`${message}\n`);
    process.exitCode = 2;
  }
}

try {
  main();
} catch {
  process.exitCode = 0;
}
