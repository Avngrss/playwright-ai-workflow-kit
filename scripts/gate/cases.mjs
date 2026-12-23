import fs from "node:fs";
import path from "node:path";
import { at, atBase, caseIdsOf, inProgress, read, ROOT, specsIn, uncommitted } from "./context.mjs";
import { ANSWER_STEP, CASE_PREFIX, caseIds, casesOf, keepsOut, numberedLines, partLinesOf, PROOFS, proofOf, readPlans, regressionMarkOf, stepRangeOf } from "./plans.mjs";
import { lastLookDay, productSourcesOf } from "../agent/product-since.mjs";
import { registered } from "./specs.mjs";
import { waitsOn, watchersOf } from "../agent/blocked-on.mjs";

/**
 * A manual case is automated whole or not at all (the plan skill, "Whole case"): no test links a case
 * its plan keeps in Not now — blocked, postponed, an owner not in this run; only "Covered by …" leaves
 * it written — and every scenario of a written case has its test. A plan written before routing
 * (`Needs:` instead of `Route:`) is held to its layers, as it was written.
 */
function checkWholeCases(_files, report, { testList }) {
  const plans = readPlans(ROOT);
  if (plans.length === 0) return;
  const testsOfCase = new Map();
  for (const { path: spec, parts, tests } of specsIn(testList, "api", "ui", "e2e")) {
    const [layer, app] = parts;
    for (const test of tests) {
      for (const id of caseIdsOf(test)) {
        const key = `${app}|${id}`;
        // A screenshot checkpoint of its own file links the case, but proves none of its scenarios.
        const scenario = test.visualCheckpoint ? null : (test.scenario ?? "");
        testsOfCase.set(key, [...(testsOfCase.get(key) ?? []), { spec, title: test.title, layer: layer.toUpperCase(), scenario }]);
      }
    }
  }
  for (const { plan, app, cases, notNow } of plans) {
    const keptOut = new Map();
    for (const line of notNow.filter(keepsOut)) {
      for (const id of line.ids) keptOut.set(id, [...new Set([...(keptOut.get(id) ?? []), line.status])]);
    }
    for (const [id, reasons] of keptOut) {
      for (const test of testsOfCase.get(`${app}|${id}`) ?? []) {
        report.fail(
          test.spec,
          `"${test.title}" links case ${id}, which ${plan} keeps in Not now (${reasons.join(", ")}) — a case is written whole or not at all: drop the link, and the test when it checks nothing else, or cover every step and take the case out of Not now (the plan skill, "Whole case")`,
        );
      }
    }
    // A routed case: every ready scenario has its test (one test, its owner's — routes.mjs and
    // repeats.mjs check which and how many). A case with a scenario written has them all.
    const ready = cases.filter((entry) => entry.route && /^ready/i.test(entry.status));
    for (const { ids, scenario, title } of ready) {
      for (const id of ids) {
        const tests = testsOfCase.get(`${app}|${id}`) ?? [];
        if (!tests.length || tests.some((test) => test.scenario === scenario)) continue;
        report.fail(
          at(...plan.split("/")),
          `case ${id} is written in part — "${title}" has no test, while ${tests.length} test(s) link the case: write it, or move the case to Not now (not in this run, or what blocks it) and drop its tests' link (the plan skill, "Whole case")`,
        );
      }
    }
    // A plan written before routing: a case planned as several blocks (its API and UI sides) repeats its Needs line — one finding.
    const seen = new Set();
    for (const { ids, needs } of cases.filter((entry) => !entry.route && entry.needs && /^ready/i.test(entry.status))) {
      for (const id of ids.filter((value) => !seen.has(value))) {
        seen.add(id);
        const tests = testsOfCase.get(`${app}|${id}`) ?? [];
        const missing = tests.length ? needs.filter((layer) => !tests.some((test) => test.layer === layer)) : [];
        if (missing.length) {
          report.fail(
            at(...plan.split("/")),
            `case ${id} needs ${needs.join("+")}, and no ${missing.join("+")} test links it — write it, or move the case to Not now and drop its other tests' link (the plan skill, "Whole case"); a refresh of the feature routes its scenarios (docs/Layer Routing Algorithm.md)`,
          );
        }
      }
    }
  }
}

/**
 * A feature plan with UI cases has decided browsers, phone and screenshots from the stand's evidence (the plan
 * skill, "Browsers, phone, screenshots"), and its cases' tags say the same as its decisions.
 */
function checkBrowsersPhoneScreens(_files, report) {
  const kinds = [
    ["browsers", "@cross-browser"],
    ["phone", "@responsive"],
  ];
  for (const { plan, journey, cases, otherChecks } of readPlans(ROOT)) {
    if (journey || !cases.some((entry) => entry.level === "UI")) continue;
    const file = at(...plan.split("/"));
    const missing = ["browsers", "phone", "screenshots"].filter((name) => !otherChecks?.[name]);
    if (missing.length) {
      report.fail(
        file,
        `has UI cases but no ${missing.map((name) => `"${name}:"`).join(", ")} line in "## Browsers, phone, screenshots" — run the probe of live-app.md on its screens and record each decision, or "none — <what was checked>" (the plan skill, "Browsers, phone, screenshots")`,
      );
      continue;
    }
    for (const [name, tag] of kinds) {
      const decision = otherChecks[name];
      const named = new Set([...decision.matchAll(new RegExp(`#(\\d+)\\s*${tag}`, "g"))].map((match) => match[1]));
      for (const entry of cases.filter((each) => each.tags.includes(tag) && !named.has(each.number))) {
        report.fail(file, `case #${entry.number} is tagged ${tag}, but "${name}:" does not name it ("#${entry.number} ${tag} — <why>") — the decision and the tag say the same`);
      }
      for (const number of named) {
        if (!cases.some((each) => each.number === number && each.tags.includes(tag))) report.fail(file, `"${name}:" names #${number} ${tag}, but that case's Tag line has no ${tag}`);
      }
    }
  }
}

/**
 * A case is Blocked only after the search (the plan skill, "Searched before blocked"): its Not now
 * reason ends " · searched: <place>; <place>" or " · searched: none (<why>)". A warning while plans
 * written before the rule catch up.
 */
function checkBlockedSearched(files, report) {
  for (const { plan, notNow } of readPlans(ROOT)) {
    const unsearched = notNow.filter(({ status, searched }) => status === "blocked" && !searched);
    if (!unsearched.length) continue;
    const named = unsearched.map(({ ids, title }) => (ids.length ? ids.join(", ") : `"${title}"`)).join("; ");
    report.warn(
      at(...plan.split("/")),
      `${unsearched.length} Blocked line(s) do not say where the tests looked (${named}) — end the reason with " · searched: <place>; <place>", or " · searched: none (<why>)" where no search lifts it (the plan skill, "Searched before blocked")`,
    );
  }
}

const BUG_CLAIM = /\b(stand is wrong|possible bug|a bug|the bug)\b/i;
const TICKET = /\b[A-Z][A-Z0-9]+-\d+\b|#\d+\b/;
const CODE_PATH = /[\w.-]+\/[\w./-]+\.\w{1,5}\b/;

/**
 * A case Blocked as the product's bug ("possible bug", "the stand is wrong") says what was read first (the verify skill,
 * "When the stand differs"): its `searched:` names the decision behind the behaviour — a ticket (the story or design
 * that set it, its comments) — and the product's code or its own tests — a file path. Blocking a right product as a
 * bug costs a case and a developer's day. Only a Blocked line this branch or the working tree added: plans written
 * before the rule keep what they had.
 */
function checkBugClaimSourced(_files, report) {
  for (const { plan, file, notNow } of plansInProgress()) {
    const before = atBase(file);
    const old = new Set(before ? before.replace(/\r\n/g, "\n").split("\n") : []);
    const unsourced = notNow.filter(
      ({ status, line, reason, searched }) => status === "blocked" && !old.has(line) && BUG_CLAIM.test(reason ?? "") && !(searched && TICKET.test(searched) && CODE_PATH.test(searched)),
    );
    if (!unsourced.length) continue;
    const named = unsourced.map(({ ids, title }) => (ids.length ? ids.join(", ") : `"${title}"`)).join("; ");
    report.fail(
      at(...plan.split("/")),
      `${unsourced.length} case(s) Blocked as a bug without the sources read (${named}) — " · searched:" names the ticket that decided the behaviour (the story or design, its comments) and the product's code or its own tests (a file path); read them first: the product may be right (the verify skill, "When the stand differs")`,
    );
  }
}

const BUG_NAMED = /\b(stand is wrong|possible bug|a bug|the bug|known bug)\b/i;

/**
 * A bug no test watches is lost: nothing tells when it is fixed (plans.md §Known bugs, "A case the bug stops"). A case
 * the bug stops is written and waits grey — a row of specs/known-bugs.md; it is Blocked only when the bug hides what
 * its later steps need, and then its *Not now* line names the row that watches the bug: the row's case id or its
 * ticket — what `known-bugs close` and a run whose known bug looks fixed read (agent/blocked-on.mjs). Only a Blocked
 * line this branch or the working tree added. specs/known-bugs.md, when changed, keeps its two tables only: a list
 * of bugs without a test watches nothing.
 */
function checkBugWatched(_files, report) {
  const file = at("specs", "known-bugs.md");
  if (!fs.existsSync(file)) return;
  const text = read(file).replace(/\r\n/g, "\n");
  const extra = [...text.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading.trim()).filter((heading) => heading !== "Closed");
  if (extra.length && inProgress("specs")?.has(file))
    report.fail(
      file,
      `${extra.map((heading) => `"## ${heading}"`).join(", ")} — a bug no test watches is not kept here: nothing tells when it is fixed. A test of its case waits grey for it (npm run known-bugs -- add), or it goes to the tracker only (plans.md §Known bugs)`,
    );
  const closed = text.search(/^## Closed\b/m);
  const rows = (closed === -1 ? text : text.slice(0, closed))
    .split("\n")
    .filter((line) => line.startsWith("|") && !/^\|\s*Test\s*\|/.test(line) && !/^\|[\s|:-]+\|$/.test(line))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().replace(/^`|`$/g, "")));
  const watchers = rows.flatMap(([test, , ticket]) => watchersOf({ test, ticket }));
  const changing = new Set(plansInProgress().map(({ file: planFile }) => planFile));
  // A line from before (on the default branch already): no run tells when its bug is fixed — a warning in every plan,
  // and each regression run lists it (scripts/run-tests.mjs), until a row watches the bug.
  for (const { plan, file: planFile, notNow } of readPlans(ROOT)) {
    const before = changing.has(planFile) ? atBase(planFile) : read(planFile);
    const old = new Set(before ? before.replace(/\r\n/g, "\n").split("\n") : []);
    const older = notNow.filter((line) => line.status === "blocked" && old.has(line.line) && BUG_NAMED.test(line.reason ?? "") && !waitsOn(line, watchers));
    if (older.length)
      report.warn(
        at(...plan.split("/")),
        `${older.length} case(s) Blocked on a bug no test watches, from before (${older.map(({ ids, title }) => (ids.length ? ids.join(", ") : `"${title}"`)).join("; ")}) — no run tells when the bug is fixed: write the case to wait grey, or name the known-bugs row that watches the bug (plans.md §Known bugs); until then each regression run lists it`,
      );
  }
  for (const { plan, file: planFile, notNow } of plansInProgress()) {
    const before = atBase(planFile);
    const old = new Set(before ? before.replace(/\r\n/g, "\n").split("\n") : []);
    const unwatched = notNow.filter((line) => line.status === "blocked" && !old.has(line.line) && BUG_NAMED.test(line.reason ?? "") && !waitsOn(line, watchers));
    if (!unwatched.length) continue;
    const named = unwatched.map(({ ids, title }) => (ids.length ? ids.join(", ") : `"${title}"`)).join("; ");
    report.fail(
      at(...plan.split("/")),
      `${unwatched.length} case(s) Blocked on a bug no test watches (${named}) — write the case and let its test wait grey (npm run known-bugs -- add); Blocked only when the bug hides what its later steps need, and then its line names the known-bugs row that watches the bug — its case id or ticket (plans.md §Known bugs)`,
    );
  }
}

/**
 * A plan with a case ready to implement holds none of the plan body's `<…>` (plans.md §Plan body): each is
 * filled from the live check and the sources, or its line is dropped — never a ready case shown to the user over
 * "<what was checked>". A code span (`<script>`) is not one.
 */
function checkPlanPlaceholders(files, report) {
  const changed = inProgress("specs");
  for (const { plan, cases } of readPlans(ROOT)) {
    if (!cases.some(({ status }) => /^ready/i.test(status))) continue;
    const file = at(...plan.split("/"));
    const lines = read(file).replace(/\r\n/g, "\n").replace(/^```[\s\S]*?^```/gm, (block) => block.replace(/[^\n]/g, " ")).split("\n");
    const left = lines.flatMap((line, index) => [...line.replace(/`[^`]*`/g, "").matchAll(/<[^\s<>][^<>]*>/g)].map(([text]) => `${index + 1}: ${text}`));
    if (!left.length) continue;
    const say = !changed || changed.has(file) ? report.fail : report.warn;
    say(file, `holds ${left.length} <…> of the plan template (${left.slice(0, 4).join(" · ")}${left.length > 4 ? " …" : ""}) — fill each from the live check and the sources, or drop its line (plans.md §Plan body)`);
  }
}

/** A block's key across versions: its case ids and scenario (a title may be retold), else its title. */
const keyOf = ({ ids, scenario, title }) => (ids.length ? `${ids.join(",")}|${scenario}` : title);
/** A block's text without its "### <n>." line: a block moved down a number is the same block. */
const bodyOf = (text) => text.split("\n").slice(1).join("\n").trimEnd();

/** A plan text's `## API brief`, its lines trimmed — "" without it. */
const briefOf = (text) => (/^## API brief\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text.replace(/\r\n/g, "\n"))?.[1] ?? "").trim();

let progress;
/**
 * The plans being written on this branch (new or changed since the default branch, or in the working tree),
 * each with `isNew` (no such plan where the branch began; a plan renamed on the branch is read at its old name),
 * its blocks that are new (`fresh`: no block of that case and scenario there) or changed (`touched`: new, or its
 * text differs, its number aside), `newParts` (its change log's `part <n> of <m>` lines new on the branch) and `briefChanged` (its `## API brief` differs). A plan the branch left alone
 * — renamed, or only its change log touched — keeps what it had. Read once per run.
 */
function plansInProgress() {
  if (progress) return progress;
  const changed = inProgress("specs");
  progress = !changed
    ? []
    : readPlans(ROOT)
        .filter(({ file }) => changed.has(file))
        .map((plan) => {
          const before = atBase(plan.file);
          // Two blocks may share a key (a case planned twice): each keeps its own text.
          const was = new Map();
          for (const block of before ? casesOf(before) : []) was.set(keyOf(block), [...(was.get(keyOf(block)) ?? []), bodyOf(block.text)]);
          const fresh = plan.cases.filter((block) => !was.has(keyOf(block)));
          const touched = plan.cases.filter((block) => !was.get(keyOf(block))?.includes(bodyOf(block.text)));
          // The change log's part lines this branch added — earlier parts were planned (and counted) before it.
          const partsBefore = new Set(before ? partLinesOf(before) : []);
          const newParts = plan.partLines.filter((line) => !partsBefore.has(line)).length;
          return { ...plan, isNew: !before, fresh, touched, newParts, briefChanged: !before || briefOf(before) !== plan.brief.trim() };
        });
  return progress;
}

/** A plan in progress by its file — undefined for a plan the branch left alone. */
const inProgressPlan = (file) => plansInProgress().find((plan) => plan.file === file);

/** The case ids a `- Drafted from:` source holds: its JSON's id when the file is here, else its file name's — [] when neither says. */
function sourceIds(drafted) {
  const file = path.resolve(ROOT, drafted);
  try {
    const { id } = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
    if (id !== undefined && id !== null) return caseIds(String(id));
  } catch {
    // not here (state/ is never committed) or not JSON — the file's name says it
  }
  return caseIds(path.basename(drafted));
}

/** A header naming the plan's cases — `- Cases: <TMS> <links>`; "none" and the template's own <…> name none. */
const BUILT_FROM_CASES = /^- Cases:[ \t]*(?!none\b|<)\S/im;

/** A saved TMS case's steps (state/sources/<id>.json, plan:block --case's shape), each with its expected result: [{ n, text }]. */
function sourceSteps(file) {
  let source;
  try {
    source = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch {
    return null;
  }
  const steps = Array.isArray(source.steps)
    ? source.steps.map((step, index) => ({ n: index + 1, text: typeof step === "string" ? step : `${step.action ?? ""} ${step.expected ?? ""}` }))
    : (numberedLines(source.steps) ?? []);
  const expected = numberedLines(source.expected);
  for (const { n, text } of expected ?? []) {
    const step = steps.find((each) => each.n === n);
    if (step) step.text = `${step.text} ${text}`;
  }
  if (source.expected && !expected && steps.length) steps.at(-1).text = `${steps.at(-1).text} ${source.expected}`;
  return steps;
}

/**
 * A TMS case's block is drafted from its saved source (plans.md §TMS cases): `plan:block --case` copies the
 * case's words and marks the steps that read the server's answer; a block typed by hand loses both. In a plan
 * built from TMS cases — its header's `- Cases: <TMS> <location>`, any TMS — a new block of a case carries the
 * command's `- Drafted from:` line, naming that case's source. A new plan whose blocks are TMS cases says where
 * they come from on that line (`none` when it only links them) — the guard is never skipped by leaving it out.
 */
function checkDraftedFromSource(_files, report) {
  for (const { plan, header, cases, fresh, isNew } of plansInProgress()) {
    const where = at(...plan.split("/"));
    if (!/^- Cases:/im.test(header)) {
      const titled = cases.filter(({ title }) => new RegExp(`^${CASE_PREFIX}\\d+\\s*·`).test(title));
      if (isNew && titled.length) {
        report.fail(
          where,
          `${titled.length} block(s) are TMS cases (${titled.map(({ title }) => title.split(" · ")[0]).join(", ")}), and the header does not say where they come from — add "- Cases: <TMS> <the folder's or the cases' links>" under the title, or "- Cases: none" when the plan only links them (plans.md §TMS cases)`,
        );
      }
      continue;
    }
    if (!BUILT_FROM_CASES.test(header)) continue;
    const typed = fresh.filter(({ ids, drafted }) => ids.length && !drafted);
    if (typed.length) {
      report.fail(
        where,
        `${typed.length} block(s) of TMS cases were not drafted from their source (${typed.map(({ title }) => `"${title.split(" · ")[0]}"`).join(", ")}) — remove each typed block, save its case as state/sources/<id>.json and add it with npm run plan:block -- ${plan} --case state/sources/<id>.json: the command copies the case's words and marks its answer steps (plans.md §TMS cases)`,
      );
    }
    const borrowed = fresh.filter(({ ids, drafted }) => {
      const named = ids.length && drafted ? sourceIds(drafted) : [];
      return named.length > 0 && !named.some((id) => ids.includes(id));
    });
    if (borrowed.length) {
      report.fail(where, `${borrowed.length} block(s) name another case's source on "- Drafted from:" (${borrowed.map(({ title, drafted }) => `"${title.split(" · ")[0]}" ← ${drafted}`).join(", ")}) — a block is drafted from its own case: npm run plan:block -- ${plan} --case state/sources/<its id>.json`);
    }
  }
}

/**
 * A case step that reads the server's answer itself (DevTools, a response — `ANSWER_STEP`) says who proves it
 * (plans.md §Layers "the answer itself"): `- Answer steps: <n> — API: …` when the answer's own fields are the
 * result (another block of the case is API), `— UI check: …` when the answer is held to the screen (this block
 * listens to it). Read in the block's steps and, when it is on this machine, in its saved source too — a block
 * retelling the step keeps it; a line present is held to its owner either way. An API block is the answer's own
 * scenario: nothing to say. A step only worded like one (a "payload limit" message on screen) is
 * `— none: <why>` — the reason in a few words.
 */
/** The step numbers an `- Answer steps:` line lists before its owner: "3, 4 — API: …" / "3–5 — UI check: …" → {3, 4} / {3, 4, 5}. */
function listedSteps(decision) {
  // The owner follows an em dash, or a spaced en dash or hyphen — "2–3" is a range, not the separator.
  const head = /^([\d,\s–-]*?)(?:\s*—|\s+[–-]\s)/.exec(decision);
  const numbers = new Set();
  for (const [, from, to] of String(head?.[1] ?? head?.[2] ?? "").matchAll(/(\d+)(?:\s*[–-]\s*(\d+))?/g)) {
    for (let n = Number(from); n <= Number(to ?? from); n++) numbers.add(n);
  }
  return numbers;
}

function checkAnswerSteps(_files, report) {
  for (const { plan, cases, touched } of plansInProgress()) {
    for (const block of touched) {
      const decision = block.answer ?? "";
      if (block.level === "API" && !decision) continue;
      const source = block.drafted ? path.resolve(ROOT, block.drafted) : null;
      const fromSource = source && fs.existsSync(source) ? (sourceSteps(source) ?? []) : [];
      const range = stepRangeOf(block.why);
      const reading = [...block.steps, ...fromSource.filter(({ n }) => !range || (n >= range[0] && n <= range[1]))].filter(({ text }) => ANSWER_STEP.test(text));
      if (!reading.length && !decision) continue;
      const where = at(...plan.split("/"));
      const named = reading.length
        ? `"${block.title}" — step(s) ${[...new Set(reading.map(({ n }) => n))].join(", ")} read the server's answer itself ("${ANSWER_STEP.exec(reading[0].text)[0]}")`
        : `"${block.title}" — "- Answer steps: ${decision}"`;
      const [, owner, why = ""] = /^[\d,\s–-]*?[—–-]\s*(API|UI check|none)\b[\s:—–-]*(.*)$/.exec(decision) ?? [];
      const unlisted = decision && owner ? [...new Set(reading.map(({ n }) => n))].filter((n) => !listedSteps(decision).has(n)) : [];
      if (unlisted.length) {
        report.fail(where, `${named}: "- Answer steps: ${decision}" does not list step(s) ${unlisted.join(", ")} — list every step that reads the server's answer: "<n>, <n> — <owner>: …" (plans.md §Layers)`);
      }
      if (!decision || decision.includes("<")) {
        report.fail(where, `${named}: say who proves them — "- Answer steps: <n> — API: the answer's own fields" (an API scenario of the case) or "— UI check: the answer against the screen" (this block listens to it), or "— none: <why>" when the step does not read the answer (plans.md §Layers)`);
      } else if (owner === "API") {
        const api = block.level === "API" || cases.some((other) => other !== block && other.level === "API" && other.ids.some((id) => block.ids.includes(id)));
        if (!api) report.fail(where, `${named}: "- Answer steps" gives them to API, and no API scenario of the case is in the plan — add it (the answer's own fields are the contract, plans.md §Layers), or say "UI check" when the answer is only held to the screen`);
      } else if (owner === "UI check") {
        const listens = block.level !== "API" && block.routes.some(({ kind }) => kind === "intercept");
        if (!listens) report.fail(where, `${named}: "- Answer steps" says "UI check", and no route of the block listens to the answer — an intercept route (docs/Layer Routing Algorithm.md §7), or give them to an API scenario`);
      } else if (owner === "none") {
        if (why.split(/\s+/).filter(Boolean).length < 3) report.fail(where, `${named}: "- Answer steps: ${decision}" — say in a few words why the step does not read the server's answer ("— none: the message on screen names the payload limit")`);
      } else {
        report.fail(where, `${named}: "- Answer steps: ${decision}" names neither "API", "UI check" nor "none" right after its step numbers ("<n> — API: …")`);
      }
    }
  }
}

/**
 * An example value tested by its criterion (`Data: … case says "<value>" → <criterion>`) is a case to rewrite in
 * the TMS: the plan's `## Manual case corrections` names the case by its id as written there (plans.md §TMS cases,
 * "Case drift" 3).
 */
function checkExampleCorrections(_files, report) {
  for (const { plan, corrections, touched } of plansInProgress()) {
    // The id as a whole word (TC-101, C101), never inside another id or a date; a bare number only at a line's ids.
    const named = ({ ids, written }) =>
      written.length
        ? written.some((id) => new RegExp(`(?<![\\w-])${id}(?!\\d)`).test(corrections))
        : ids.some((id) => new RegExp(`^- (?:[^\\n—]*,\\s*)?${id}(?!\\d)`, "m").test(corrections));
    const missing = touched.filter((block) => block.ids.length && /case says "(?!<value>)/i.test(block.data ?? "") && !named(block));
    if (!missing.length) continue;
    report.fail(
      at(...plan.split("/")),
      `${missing.length} block(s) test an example value by its criterion, and "## Manual case corrections" does not name their case (${missing.map(({ title }) => title.split(" · ")[0]).join(", ")}) — add "<case id> step <n> — data "<the case's value>" → "<the criterion>"" for each (plans.md §TMS cases)`,
    );
  }
}

/**
 * A plan of more than 8 ready scenarios that is new on this branch or gains new blocks has had an independent
 * review (plans.md §Confirm before any code, `/review <plan>`) no older than its last change: its header's
 * `- Review: independent <YYYY-MM-DD> — …`. A heal or a refresh changing its blocks needs none. A plan in parts
 * (plans.md §A big source in parts) needs none: its new ready scenarios stay within 8 per part line its change log
 * gains on this branch — a part planned before the branch began allows nothing now.
 */
function checkPlanReview(_files, report) {
  for (const { plan, cases, review, newestChange, isNew, fresh, inParts, newParts } of plansInProgress()) {
    if (inParts) {
      const added = fresh.filter(({ status }) => /^ready/i.test(status)).length;
      const allowed = 8 * Math.max(1, newParts);
      if (added > allowed) report.fail(at(...plan.split("/")), `planned in parts, yet ${added} new ready scenarios for ${Math.max(1, newParts)} part(s) new on this branch — at most 8 a part (plans.md §A big source in parts): move the rest into a later part's "- Part <n> · … · Postponed since …" line, or name each part planned in a "## Change log" line (part <n> of <m>)`);
      continue;
    }
    const ready = cases.filter(({ status }) => /^ready/i.test(status));
    if (ready.length <= 8 || (!isNew && !fresh.length)) continue;
    const where = at(...plan.split("/"));
    if (!review) {
      report.fail(where, `${ready.length} ready scenarios and no independent review — run /review ${plan} in a new chat before the confirm (plans.md §Confirm before any code), answer each finding, then add "- Review: independent <YYYY-MM-DD> — <n> findings, each fixed or answered" under the plan's title`);
    } else if (newestChange && newestChange > review) {
      report.fail(where, `changed on ${newestChange}, after its independent review of ${review} — review the change again (/review ${plan}) and update the "- Review:" line`);
    }
  }
}

/** A P3 case ready while the plan is written — P1 and P2 are written, P3 goes to Not now "Postponed" (plans.md §Rating). */
function checkP3Postponed(_files, report) {
  for (const { plan, touched } of plansInProgress()) {
    const p3 = touched.filter(({ status, priority }) => /^ready/i.test(status) && priority === "P3");
    if (!p3.length) continue;
    report.warn(
      at(...plan.split("/")),
      `${p3.length} P3 case(s) ready (${p3.map(({ title }) => title.split(" · ")[0]).join(", ")}) — P1 and P2 are written, a P3 case goes to Not now "Postponed" unless the user chose it (plans.md §Rating)`,
    );
  }
}

/**
 * "<METHOD> <path>" pairs a text names: `GET /api/orders/{id}`, `POST api/cart`, `GET …/orders` (a path cut short
 * with "…"), `**GET** /api/x`, a table's `| GET | /api/x |`. A path has a "/" — "a second GET with a wrong id" names none.
 */
const CALL = /\b(GET|POST|PUT|PATCH|DELETE|QUERY|HEAD|OPTIONS)\b[*`|\s]+((?:…|\.\.\.)?[\w{}<>:.-]*\/[\w{}<>:.\/-]*[\w}>])/g;
/**
 * A path as one key: no query, every parameter (`{id}`, `:id`) `{}`, a family placeholder (`<section>`) `*`, no
 * leading slash, any case; `…` kept as "a path ending so".
 */
const pathKey = (path) =>
  path
    .replace(/[?#].*$/, "")
    .replace(/<[^>]*>/g, "*")
    .replace(/\{[^}]*\}|:\w+/g, "{}")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
const callsIn = (text) => [...String(text ?? "").matchAll(CALL)].map(([, method, path]) => ({ method, key: pathKey(path.replace(/^(?:…|\.\.\.)\/?/, "")), cut: /^(?:…|\.\.\.)/.test(path) }));
/** A named call's key as a pattern: `*` — a family — one or more segments; a cut path any start. */
const keyPattern = ({ key, cut }) =>
  new RegExp(`^${cut ? "(?:.+/)?" : ""}${key.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+(?:/[^/]+)*")}$`);
/** A brief's call is a route's: the same method and path — a family (`GET /api/x/<section>`) covered by any one of its members. */
const sameCall = (named, { method, key }) => named.method === method && keyPattern(named).test(key);
/** A brief's call a Not now line names — either one's path may be the other's cut short. */
const parkedCall = (named, call) => call.method === named.method && (keyPattern({ ...named, cut: true }).test(call.key) || keyPattern({ ...call, cut: true }).test(named.key));
/**
 * A call's own mark that only setup, cleanup or a lookup makes it — "— setup", "(cleanup)", "- the lookup" right
 * after it, before the next call of the line: no scenario of its own owes it.
 */
const AID = /[—–(-]\s*(?:(?:a|an|the|its|for|by)\s+)*(setup|cleanup|lookups?|look-?up|oracle|seed|sweep|undo|sign-?in)\b/i;
/** The brief's calls no mark exempts, each judged on its own part of its line. */
const briefCalls = (brief) =>
  brief.split("\n").flatMap((line) => {
    const found = [...line.matchAll(CALL)];
    return found.filter((match, index) => !AID.test(line.slice(match.index + match[0].length, found[index + 1]?.index ?? line.length))).flatMap(([text]) => callsIn(text));
  });
/** No git here: every plan is being written. Asked once. */
let gitless;
const withoutGit = () => (gitless ??= inProgress("specs") === null);

/**
 * Every call the plan's `## API brief` names is accounted for (plans.md §Plan body, §TMS cases "Gap"): a route
 * of the plan sends or reads it, a Not now line names it (a contract call no case covers is a `Gap`), or its
 * own mark says only setup, cleanup or a lookup makes it. A call left only in the brief is coverage nobody sees
 * is missing. Fails in a plan new on the branch, or whose brief or blocks the branch changed; warns in the rest.
 */
function checkApiBrief(_files, report) {
  for (const { plan, file, brief, cases, notNow } of readPlans(ROOT)) {
    const routed = cases.flatMap(({ routes }) => routes.flatMap((route) => [route, ...(route.read ? [route.read] : [])])).filter(({ method, path: route }) => method && route).map(({ method, path: route }) => ({ method, key: pathKey(route) }));
    const parked = notNow.flatMap(({ line }) => callsIn(line));
    const loose = briefCalls(brief).filter((named) => !routed.some((call) => sameCall(named, call)) && !parked.some((call) => parkedCall(named, call)));
    if (!loose.length) continue;
    const names = [...new Set(loose.map(({ method, key, cut }) => `${method} ${cut ? "…/" : "/"}${key.replace(/\*/g, "<…>")}`))];
    const writing = inProgressPlan(file);
    const say = withoutGit() || (writing && (writing.isNew || writing.briefChanged || writing.touched.length)) ? report.fail : report.warn;
    say(
      at(...plan.split("/")),
      `"## API brief" names ${names.join(", ")}, which no route sends and no Not now line names — a call no case covers is a Not now "Gap" (the user decides), a call only setup, cleanup or a lookup makes says so on its brief line (plans.md §Plan body)`,
    );
  }
}

/**
 * A later step showing a value of an earlier answer is that answer's (docs/Layer Routing Algorithm.md §7):
 * `no-request · screen …` on that step — a reopen from the front end's cache and a value the browser works out of
 * the answer (a masked card, a client-side total) too — its check or fields on the answer's line; `screen-only`
 * holds what no answer does (a message, a label). Fails in a block being written, warns in one the branch left alone.
 */
function checkLaterScreenOnly(_files, report) {
  for (const { plan, file, cases } of readPlans(ROOT)) {
    const writing = new Set((inProgressPlan(file)?.touched ?? []).map(keyOf));
    for (const block of cases.filter(({ status }) => /^ready/i.test(status))) {
      const heard = block.routes.filter(({ kind }) => kind === "intercept").map(({ step }) => step ?? 0);
      if (!heard.length) continue;
      const first = Math.min(...heard);
      const say = withoutGit() || writing.has(keyOf(block)) ? report.fail : report.warn;
      for (const shown of block.routes.filter(({ kind, step, screen }) => kind === "screen-only" && (step ?? 0) > first && screen.some(({ kind: shownAs }) => shownAs === "value"))) {
        say(
          at(...plan.split("/")),
          `"${block.title}" — Route (step ${shown.step}) "${shown.line}": a value shown after the answer of step ${first} is that answer's — "no-request · screen …" on this step (a reopen from cache, a value the browser works out of it), its check or fields on step ${first}'s line; screen-only only for what no answer holds (a message, a label) (docs/Layer Routing Algorithm.md §7)`,
        );
      }
    }
  }
}

/**
 * Every `check:` rule a ready block routes says how strongly it proves its result (plans.md §Routes "How strongly"),
 * on the block's `- Rules:` line: "`totalsAddUp` (consistency) — PRD §Reports". Coverage reads it — without it the
 * rule counts as `consistency`. Fails in a block being written, warns in one the branch left alone.
 */
function checkRuleProofs(_files, report) {
  for (const { plan, file, cases } of readPlans(ROOT)) {
    const writing = new Set((inProgressPlan(file)?.touched ?? []).map(keyOf));
    for (const block of cases.filter(({ status }) => /^ready/i.test(status))) {
      const { undeclared } = proofOf(block);
      if (!undeclared.length) continue;
      const say = withoutGit() || writing.has(keyOf(block)) ? report.fail : report.warn;
      say(
        at(...plan.split("/")),
        `"${block.title}" — its rule(s) ${undeclared.map((name) => `\`${name}\``).join(", ")} say no strength on "- Rules:" — "\`<rule>\` (${PROOFS.filter((proof) => proof !== "display").join(" | ")}) — <where it is written>": what a wrong but consistent server would still pass decides it (plans.md §Routes "How strongly")`,
      );
    }
  }
}

/**
 * A lock the plan gives its cases — `- Locks: <lock> — <the shared state> — cases #1, #3` (several joined by " · ",
 * `every case` for all) — is declared on their tests, the test's own or its describe's (`tests[].locks` of the test
 * list), before any run: a test changing that state without it runs beside the others and breaks them a round later.
 * A block's tests are those linking its case and scenario — a block without a case, the test of its title. Only the
 * blocks being written; a lock the map does not register is checkLocks' finding, not this one.
 */
function checkPlannedLocks(_files, report, { testList }) {
  const writing = plansInProgress().filter(({ touched }) => touched.length);
  if (!writing.length) return;
  const known = new Set(registered("Shared state (test locks)"));
  const testsOf = new Map();
  const add = (key, test) => testsOf.set(key, [...(testsOf.get(key) ?? []), test]);
  for (const { path: spec, parts, tests } of specsIn(testList, "api", "ui", "e2e")) {
    for (const test of tests) {
      const entry = { spec, title: test.title, scenario: test.scenario ?? "", locks: test.locks ?? [] };
      for (const id of caseIdsOf(test)) add(`${parts[1]}|${id}`, entry);
      add(`${parts[1]}|title|${test.title}`, entry);
    }
  }
  for (const { plan, app, file, cases, touched } of writing) {
    const ready = cases.filter(({ status }) => /^ready/i.test(status));
    const wanted = new Map();
    for (const [, line] of read(file).replace(/\r\n/g, "\n").matchAll(/^- Locks:\s*(.+)$/gm)) {
      for (const part of line.split(/\s+·\s+/)) {
        const lock = /^`?([a-z0-9]+(?:-[a-z0-9]+)*)`?/.exec(part.trim())?.[1];
        if (!lock || !known.has(lock)) continue;
        const numbers = new Set();
        if (/every case/i.test(part)) for (const block of ready) numbers.add(Number(block.number));
        for (const [, from, to] of part.matchAll(/#(\d+)(?:\s*[–-]\s*#?(\d+))?/g)) {
          for (let n = Number(from); n <= Number(to ?? from); n += 1) numbers.add(n);
        }
        for (const n of numbers) wanted.set(n, [...(wanted.get(n) ?? []), lock]);
      }
    }
    const touchedNow = new Set(touched.map(keyOf));
    for (const block of ready.filter((entry) => touchedNow.has(keyOf(entry)))) {
      const tests = block.ids.length
        ? block.ids.flatMap((id) => (testsOf.get(`${app}|${id}`) ?? []).filter(({ scenario }) => scenario === block.scenario))
        : (testsOf.get(`${app}|title|${block.title}`) ?? []);
      for (const lock of wanted.get(Number(block.number)) ?? []) {
        for (const test of new Set(tests)) {
          if (test.locks.includes(lock)) continue;
          report.fail(
            test.spec,
            `"${test.title}" — ${plan} gives its case the lock "${lock}" (- Locks:), and the test does not declare it — declare it on the test or its describe before the first run (specs.md §Isolation and shared state)`,
          );
        }
      }
    }
  }
}

/**
 * One walk of the stand serves the plan and the code (live-app.md §The screen map): a plan being typed now (changed
 * in the working tree, not committed) with a new UI or E2E block ready to implement keeps what its walk saw in
 * state/screen-map/<app>.md — an entry seen on or after the plan's newest change-log day. Without it implement walks
 * the same screens again. Only for the writer's own working tree: state/ is git-ignored, CI and another machine have
 * no map, and a committed plan is never judged.
 */
function checkScreenMap(_files, report) {
  const typing = uncommitted("specs")?.changed;
  if (!typing?.size) return;
  for (const { plan, file, app, fresh, newestChange } of plansInProgress()) {
    if (!typing.has(file)) continue;
    const onScreen = fresh.filter(({ level, status }) => (level === "UI" || level === "E2E") && /^ready/i.test(status ?? ""));
    if (!onScreen.length) continue;
    const map = at("state", "screen-map", `${app}.md`);
    const seen = fs.existsSync(map) ? [...read(map).matchAll(/— seen (\d{4}-\d{2}-\d{2})\b/g)].map(([, date]) => date).sort().at(-1) : null;
    if (seen && (!newestChange || seen >= newestChange)) continue;
    report.fail(
      at(...plan.split("/")),
      `${onScreen.length} new UI/E2E block(s) planned, but ${seen ? `state/screen-map/${app}.md was last written ${seen}, before this plan's change of ${newestChange}` : `state/screen-map/${app}.md is missing`} — the plan's live walk writes each screen its cases touch there (locators, test ids, the requests its routes read: live-app.md §The screen map), and implement takes them from it instead of walking again`,
    );
  }
}

/**
 * The product looked at before new blocks are planned (the plan skill §2 "What changed in the product"): a plan being
 * typed now with new ready blocks has state/product-changes/<app>.md (npm run product:changes) dated on or after its
 * newest change-log day, or says why not in a `- Product source: none — <why>` line. Silent for an app with no
 * `product source:` line and on CI: state/ is the writer's own, and a committed plan is never judged.
 */
function checkProductLooked(_files, report) {
  if (process.env.CI) return;
  const typing = uncommitted("specs")?.changed;
  if (!typing?.size) return;
  for (const { plan, file, app, fresh, newestChange } of plansInProgress()) {
    if (!typing.has(file) || !productSourcesOf(ROOT, app).length) continue;
    const ready = fresh.filter(({ status }) => /^ready/i.test(status ?? ""));
    if (!ready.length || /^- Product source:\s*none\b/im.test(read(file))) continue;
    const looked = lastLookDay(ROOT, app);
    if (looked && (!newestChange || looked >= newestChange)) continue;
    report.fail(
      at(...plan.split("/")),
      `${ready.length} new block(s) planned, but ${looked ? `the product was last looked at ${looked}, before this plan's change of ${newestChange}` : `state/product-changes/${app}.md is missing`} — look first: npm run product:changes -- ${app} (its merges since the tests' last green run), then one run of the feature's existing tests; no source readable here → a "- Product source: none — <why>" line in the plan`,
    );
  }
}

// A step that only looks — no action of its own sends anything: "Check the total", "Verify the list shows …".
const LOOKS_ONLY = /^(?:check|verify|observe|look|see|ensure|confirm|make sure)(?!\p{L})/iu;
const ACTS = /\b(?:open|click|press|tap|select|choose|pick|save|submit|send|enter|type|fill|navigate|go to|reload|refresh|filter|sort|switch|expand|collapse|delete|remove|add|create|edit|change|upload|search|apply|log ?in|sign ?in|scroll)\w*/iu;
// A screen's label the brief names beside a call: "Choose delivery", “Save”, «Save», **Save**.
const LABEL = /"([^"\n]{3,60})"|“([^”\n]{3,60})”|«([^»\n]{3,60})»|\*\*([^*\n]{3,60})\*\*/g;

/**
 * Each `Route (step n)` of a block being written sits on a step the block has, and its kind fits the step
 * (docs/Layer Routing Algorithm.md §7): an `intercept` on a step that only looks ("Check the total") is warned —
 * the answer came in on the step whose action sent it; a `no-request` / `screen-only` step whose action is a
 * label the plan's `## API brief` ties to a call ("Choose delivery" — GET /api/delivery-options) sends it, so it fails.
 */
function checkRouteSteps(_files, report) {
  for (const { plan, brief, touched } of plansInProgress()) {
    const where = at(...plan.split("/"));
    const tied = brief.split("\n").flatMap((line) => {
      const calls = callsIn(line);
      if (!calls.length) return [];
      return [...line.matchAll(LABEL)].map((match) => ({ label: match.slice(1).find(Boolean).trim(), call: `${calls[0].method} /${calls[0].key}` }));
    });
    for (const block of touched.filter(({ status, routes }) => /^ready/i.test(status) && routes.length)) {
      const numbers = block.steps.map(({ n }) => n);
      for (const route of block.routes) {
        const step = route.step === null || route.step === undefined ? null : block.steps.find(({ n }) => n === route.step);
        if (route.step != null && numbers.length && !step) {
          report.fail(where, `"${block.title}" — Route (step ${route.step}) names a step the block does not have (its steps: ${numbers.join(", ")}) — the case's own numbers (docs/Layer Routing Algorithm.md §7)`);
          continue;
        }
        if (route.kind === "intercept" && step && LOOKS_ONLY.test(step.action) && !ACTS.test(step.action.replace(LOOKS_ONLY, ""))) {
          report.warn(where, `"${block.title}" — Route (step ${route.step}) listens to ${route.method} ${route.path} on a step that only looks ("${step.action.slice(0, 60)}") — the answer comes in on the step whose action sends it; this step is "no-request · screen …" (docs/Layer Routing Algorithm.md §7)`);
        }
        if (route.kind !== "no-request" && route.kind !== "screen-only") continue;
        for (const each of step ? [step] : block.steps) {
          const hit = tied.find(({ label }) => each.action.toLowerCase().includes(label.toLowerCase()));
          if (hit) {
            report.fail(where, `"${block.title}" — Route${step ? ` (step ${route.step})` : ""} is ${route.kind}, and step ${each.n} acts on "${hit.label}", which "## API brief" ties to ${hit.call} — the step sends it: an intercept route of that call, or the brief's line corrected (docs/Layer Routing Algorithm.md §7)`);
            break;
          }
        }
      }
    }
  }
}

/**
 * A Not now `Covered by …` names what covers the case (plans.md §TMS cases): `#N` — a ready block of this plan;
 * `<spec path>` — a file that is here; `— the same as <id>` — a test of that file linking that case. Lines new on
 * the branch: a cover that is not there is a case nobody runs.
 */
function checkCoveredBy(_files, report, { testList }) {
  for (const { plan, file, cases, notNow } of plansInProgress()) {
    const before = new Set((atBase(file) ?? "").replace(/\r\n/g, "\n").split("\n"));
    const where = at(...plan.split("/"));
    for (const { line } of notNow.filter(({ status, line: text }) => status.startsWith("covered by") && !before.has(text))) {
      const named = /· Covered by\s+(.+?)(?:\s+since \d{4}-\d{2}-\d{2})?\s*(?:—\s*(.*))?$/.exec(line);
      if (!named) continue;
      const [, cover, why = ""] = named;
      const title = /^- (.+?) · TMS:/.exec(line)?.[1] ?? line.slice(2);
      const number = /^#(\d+)$/.exec(cover.trim())?.[1];
      if (number) {
        const block = cases.find(({ number: n }) => String(n) === number);
        if (!block || !/^ready/i.test(block.status)) report.fail(where, `"${title}" is "Covered by #${number}", and block #${number} of the plan is ${block ? `not ready (${block.status})` : "not there"} — name the block that proves it, or keep the case in Not now with its own reason (plans.md §TMS cases)`);
        continue;
      }
      const target = cover.trim().replace(/^`|`$/g, "");
      if (!/[\\/]|\.md$/.test(target) || /\s/.test(target)) continue;
      const found = [target, path.join("tests", target), path.join("specs", target)].map((each) => path.resolve(ROOT, each)).find((each) => fs.existsSync(each));
      if (!found) {
        report.fail(where, `"${title}" is "Covered by ${target}", and no such file is here — the spec or plan's path as it is in the test home (plans.md §TMS cases)`);
        continue;
      }
      const same = new RegExp(`the same as\\s+${CASE_PREFIX}?(\\d+)`).exec(why)?.[1];
      const spec = testList.files.find((entry) => path.resolve(ROOT, entry.file) === found);
      if (same && spec && !spec.tests.some((test) => caseIdsOf(test).some((id) => String(id).replace(/\D/g, "") === same))) {
        report.fail(where, `"${title}" is "Covered by ${target} — the same as ${same}", and no test of that file links case ${same} — name the test that links it, or keep the case in Not now with its own reason (plans.md §TMS cases)`);
      }
    }
  }
}

// What names a person in a committed plan: an address (the examples' domains and <placeholders> aside), a person's id or personnel number.
const EMAIL = /(?<![\w.<])[\w.+-]+@(?!example\.(?:com|org|net)\b)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i;
const PERSON = /\b(?:person(?:al)?|employee|user)[ _-]?(?:id|number|no)\b\s*[:=#]?\s*\d{2,}|\bpersonnel number\s*[:=#]?\s*\d+/i;

/** A plan is committed: no person's address, id or personnel number in its new lines — the account and its data stay in .env and on the stand. */
function checkPersonalData(_files, report) {
  for (const { plan, file } of plansInProgress()) {
    const before = new Set((atBase(file) ?? "").replace(/\r\n/g, "\n").split("\n"));
    const lines = read(file).replace(/\r\n/g, "\n").split("\n");
    const found = lines.flatMap((line, index) => (!before.has(line) && (EMAIL.test(line) || PERSON.test(line)) ? [index + 1] : []));
    if (found.length) report.fail(at(...plan.split("/")), `line(s) ${found.join(", ")} name a person — an e-mail, a person's id or personnel number; a plan is committed: say "the run account" / "<customer>" and keep the value in .env or the stand (plans.md §Plan body)`);
  }
}

/**
 * Every case the TMS marks for regression is planned (plans.md §TMS cases, "The regression mark"): with the map's
 * `- TMS regression mark:` line, a plan built from TMS cases (`- Cases: <TMS> <location>`) and written on this branch
 * names in its header `- Marked: <ids>` — every case of its set carrying the mark, as the TMS answered — or
 * `- Marked: none`, and each of them has a block or a Not now line with its reason. A marked case nobody planned is a
 * case nobody runs and nobody decided to leave out.
 */
function checkMarkedPlanned(files, report) {
  const map = at("specs", "project-map.md");
  const mark = fs.existsSync(map) ? regressionMarkOf(read(map)) : null;
  if (!mark) return;
  for (const { plan, header, marked, cases, notNow } of plansInProgress()) {
    if (!BUILT_FROM_CASES.test(header)) continue;
    const where = at(...plan.split("/"));
    if (marked === null) {
      report.fail(
        where,
        `the plan is built from TMS cases and the map names the regression mark (${mark}), and its header has no "- Marked:" line — add "- Marked: <every case of the set carrying the mark, as the TMS answered>" (or "- Marked: none") under "- Cases:", then plan each of them: a block, or a Not now line with its reason (plans.md §TMS cases)`,
      );
      continue;
    }
    const planned = new Set([...cases.flatMap(({ ids }) => ids), ...notNow.flatMap(({ ids }) => ids)]);
    const missing = marked.filter((id) => !planned.has(id));
    // Named as the Marked line writes them (TC-302), not by their bare numbers.
    const shown = (id) => /^- Marked:.*$/m.exec(header)?.[0].match(new RegExp(`[^\\s,;]*\\b${id}\\b`))?.[0] ?? id;
    if (missing.length) {
      report.fail(
        where,
        `${missing.length} case(s) marked for regression (${mark}) are neither planned nor in Not now: ${missing.map(shown).join(", ")} — read each case's steps, then give it a block (npm run plan:block -- <plan> --case state/sources/<id>.json) or a Not now line with its reason (Covered by, Postponed, Blocked, Cannot be automated); a marked case is never left out unnamed (plans.md §TMS cases)`,
      );
    }
  }
}

export const caseRules = [
  checkRouteSteps,
  checkCoveredBy,
  checkPersonalData,
  checkMarkedPlanned,
  checkPlannedLocks,
  checkWholeCases,
  checkBrowsersPhoneScreens,
  checkBlockedSearched,
  checkBugClaimSourced,
  checkBugWatched,
  checkPlanPlaceholders,
  checkScreenMap,
  checkProductLooked,
  checkDraftedFromSource,
  checkAnswerSteps,
  checkExampleCorrections,
  checkPlanReview,
  checkP3Postponed,
  checkApiBrief,
  checkLaterScreenOnly,
  checkRuleProofs,
];
