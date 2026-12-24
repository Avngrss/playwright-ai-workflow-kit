---
name: verify
description: Verify, heal, triage, review and coverage — one npm run verify of what was written or healed (gate, can-fail, one run), the Allure report, one automatic heal after a fresh implement, reviews (an independent one via /review in a new chat), a summary led by the verdict; heal one or two red tests; triage a red run (three or more, or CI) with sources quoted; explain a failure; a TMS suite's coverage; a feature's escaped bugs. Use after the implement skill, when tests fail, when asked to verify, review, heal, triage ("triage the run") or explain, for "coverage of <TMS link>", "escaped bugs of <feature>", or when someone asks where a test shows up in the report.
---

# Verify

Rules: each step names the sections it follows — of `02-guardrails.md`, `code.md`, `plans.md`, `live-app.md`,
`api.md` and `01-workflow.md` mostly.

**Which path** — first match wins (`01-workflow.md` §Which path; a run summary's last line names it):
- a product or rule change named (a ticket, a doc, the user's words), red tests or not → a refresh, the plan skill §3;
- `/heal explain`, "what does this failure mean" → §8.1 only;
- one or two red tests (`/heal`, "heal the red tests: <spec>:<line> …"), or "retest the fixed known bugs: <spec>:<line> …" → §8, its short path;
- three or more, a CI run (`/triage`, "triage the run <link>") → §10;
- `/coverage`, "coverage of <TMS link>" → §9 only, read-only;
- `/escaped-bugs`, "escaped bugs of <feature>" → §11 only, read-only but its plan's header line;
- `/blocked`, "recheck the blocked cases", a run summary's "Blocked cases that may lift" → §12 only, read-only until the user chooses;
- after the implement skill, `/verify`, "verify the … tests" → §1–§7; red after a fresh implement → §8 once.

## 1. Must tests run?

Only a plan changed, no test file → `not run`, go to §6 (the plan and any map edits). Tests or support code
written or healed → required.

## 2. One command — `npm run verify`

From the repository root:

```bash
npm run verify -- <app> <spec[:line]…> [--also <spec[:line]…>] [--can-fail <spec>:<line>=<the line as spoiled>…] [--fresh-role <role…>] [--with-browsers]
```

- `<spec…>` — the app's specs this run wrote or changed; `:<line>` (any line inside a test) narrows to that test —
  the whole spec runs when a file it imports under `src/` changed (the block: `whole spec: <file> changed`),
  can-fail still at the named lines; a named spec with no test run fails ("did not run").
- `--also` — other specs (other features' or apps') calling a member this run changed or removed (a method, reader,
  rule, answer path; its name searched in `tests/`), in this same run, never one before; none for an added member or
  a widened type (the type check proves every caller), but for a narrowed type or schema.
- `--fresh-role <role…>` — a further role a written test signs in as (§3).
- `--with-browsers` — a touched spec holds `@cross-browser` or `@responsive` tests: also Firefox, WebKit and the
  phone, same run (Firefox and WebKit downloaded once when missing: say so).

It runs the gate (`qa:gate`, {{pack:type-checker}} included), can-fail, then **one run** with `--retries=0` (a pass on a retry is
unstable, not green; the stand's second pass and a failed stand smoke's rerun included), stops at the first that
fails, its last line saying why; the block is in `test-results/verify.json`, the summary in `reports/test-result.md`
(§7). Then:
- gate findings → fixed as they say (`02-guardrails.md` §Quality gate), the command again: no run spent;
- a red run → by its verdicts, §5; a neighbour (`--also`) red on its own check in code this run did not touch →
  its verdict in the summary, never healed here;
- `!!!` (a spoiled line not proven put back) → restored by hand before anything else; a verify cut off with lines
  spoiled → `npm run verify -- --restore` (the gate fails until they are back).

No other test command in a verification (no layer script, raw {{pack:raw-runner}}, `--reporter` — `code.md` §The
Allure report) but §8.6's repeat.

{{pack:can-fail}}

`npm run can-fail:pick` names the changed tests that need one, with a ready spoiled line each: confirm it is the
test's main check (the one its case is about), else spoil that one.

**Reading can-fail** (the block's `Can fail:` line, as that section reads it) — **red elsewhere** (the test does not
reach its check, or a spoiled `check:` whose answer failed its status first — the rule never ran; the error:
`test-results/verify.log`) → back to the test's path (its plan's `Route:`), then again;
a stand cause (out of time, stand unavailable, sign-in) → again once the stand answers; still elsewhere → without
it, "not proven — <why>" in the summary · **green — blind** (a reader matching anything, a value compared with
itself, a check caught or optional, a rule restating the answer) → fixed, then again · **not run** → as its reason
says.

**A fix after it** that changes a test (a heal, a review finding) → the command again on the fixed tests only
(`<spec>:<line>`), `--also` for callers of a member it changed, `--can-fail` only for a test whose checks the fix
changed; the report then shows that
run only (coverage keeps each test's last result): say so.

**A run the user does not allow** (tests writing to a kept or shared item) is never retried in another form or cut
down: the tests stay written; ask once to allow it or to run it themselves (the exact command), then read its
block. No run → **written — not run**: the review still runs, no case marked in the TMS. A test the user forbids
is left out, listed "not run — <why>".

## 3. A further role's sign-in, exercised once

Saved sessions stay fresh while tests are written, so a test this run wrote or changed under a role other than the
first account (the `role` option, a second account's fixture, a second browser context) signs it in afresh: for the
run, that role's existing `state/<app>.<role>.<host>.session.json`, `….api.json` (API modes) and
`….refresh.json` (`refresh-token`) move to `<file>.aside`, never deleted, never a `….failed.json` (a refused
sign-in stays paused). Not for a spec only trimmed. `--fresh-role <role…>` does it: the files move aside after the
gate, and what the run did not write again comes back at the end, however it ends (the block's `Fresh roles:`).

## 4. The report — open it for the user

Whenever tests ran: `npm run allure:open` in the background; its `http://localhost:<port>` is the summary's
`Report:`, never killed or restarted while it serves. No results → `Report: not generated (<reason>)`, not a
verification failure. How it is built, where a test shows up: `code.md` §The Allure report (per app:
`reports/allure/html/awesome-<app>/`). It shows only what ran; a suite's full coverage is §9.

## 5. Classify — and heal once after a fresh implement

The block's first word: `passed` | `failed` | `partly passed` | `not run`. This run just wrote the code (the
implement skill, a refresh's edits) and it is `failed` or `partly passed` → §8 once, the command again (§2 "A fix
after it"; `--can-fail` only for a test not proven yet or whose check the heal changed), then review the retried
result. One automatic attempt; requirement drift (§8.4) → stop, the user decides. Still failing, or a heal or a
verify on its own → report the real state honestly. The block's last line says which: `now the automatic heal:
<spec>:<line> …` — done before anything else, never left for the user — or `still red after the automatic heal`
(`reports/verify-state.json` keeps the attempt).

## 6. Review

Read-only — no edits but to fix an independent review's finding (§6.2).

### 6.1 What the gate cannot check

This run's change set (a plan-only run: the plan and the map edits). What `qa:gate` fails or warns is a finding as
it words it, never re-checked by hand. A finding: `<file> — <issue> — the smallest fix`, rated by `01-workflow.md`
§Severity, with evidence. One line per check:

- **Scope** — only the selected cases and owners; every ready case written or in *Not now* with a reason; no test
  without a plan basis, no P3 while a P1/P2 is missing, no case outside the TMS set (basis `test-cases`), no
  `blocked` case written without new evidence.
- **The plan matches the code** (`plans.md` §Confirm before any code); no password in chat or a plan.
- **Value and routes** — each scenario proven once, by its owner's one test along its route (`plans.md` §Layers,
  §Routes): no UI test re-asserting its API test, no one-page E2E; documented negatives covered or `blocked` with a
  reason, none for undocumented behaviour.
- **Plain happy path vs optional-path positive** — a form or mutation's success never covered only by an optional
  variant (an attachment, a promo code, an avatar, an opt-in) without the plain path of required fields, smoke too.
- **Positive + negative per mutation** — no mutation endpoint with only negatives (no success contract checked),
  nor only positives while a documented negative is ready.
- **Real expected values** (`code.md` §Checks), **messages** (`ui.md` §Who checks what), **API schemas**
  (`api.md` §Response schemas), **the shared account's state** (`data-and-fixtures.md` §Nothing stays on the
  stand; loaded and empty markers for every role and both data states, `ui.md` §Opening a page).
- **Synchronisation and hidden flow** (changed UI and E2E code) — each action followed by its result state, a
  navigation by the destination's ready marker; no click-until loop or `try/catch` as a retry; no journey in a
  fixture, hook or helper (`data-and-fixtures.md` §Never hide the action under test); an E2E ends on a
  user-visible outcome.
- **Abstractions** — the cleanup triggers of `code.md` §When an abstraction earns its cost and `ui.md` §Before
  accepting UI code; the fix is a refactor on request (`ui.md` §Ownership decisions and refactoring).
- **Data** (`data-and-fixtures.md`) — valid builder defaults, explicit negative data, cleanup, no order
  dependency. **Recommendation-first evidence** — an inferred fixture proposed as §Adding a fixture says and
  accepted; fixture layering never changed unasked.
- **Severity and opt-in tags** — each test's severity is its plan scenario's (the report reads it; the test declares
  none); `@visual`, `@cross-browser`, `@responsive` only with a plan reason; a visual baseline
  changed only on "Approve baseline: yes".
- **Security of changed code** — by paths and categories, never a value (`02-guardrails.md` §Secrets and settings,
  §Sensitive data in artifacts), what the gate's patterns miss: a login or register response attached or logged, a
  credential the token pattern misses, a guessed sensitive-field list, a `.env`, storage state or saved session as
  a test asset, values unmasked where `@visual` checks exist, a scratch dump left, a secret or `state/*.json` in what
  would be committed.
- **Security of config and CI** — {{pack:runner-config}} changed or sign-in / form UI added → screenshot, trace and
  video retention on failure, a sign-in trace only with a plan note, Allure environment info hosts only; CI changed
  → what it uploads (`test-results/`, `playwright-report/`, Allure) and publishes, retention and access.
- **Shared code changed only on request** (`02-guardrails.md` §Shared code) — asked for, minimal, no product
  logic, named in the summary; otherwise Major: put it back or ask.

Nothing found → `Review: none`.

### 6.2 Independent review

When, why and its five kinds: `02-guardrails.md` §Never fitted to the product; the brief:
`agents/commands/review.md`. Once this run's tests passed:

- **Full** (every test this run wrote new) — a **new chat** running `/review` (its line in §7's Next), its report
  brought back here; once per feature — a feature written in parts gets it after its last part, over every test its
  parts wrote (an earlier part answers the light review's question here). The reviewer on a lighter tier of the
  same model family where the host lets the caller choose. Declined, or no new chat can run → the brief followed here, reading only what it lists: **not
  independent**.
- **Light** (only existing tests this run changed: a heal, a refresh, a triage fix) — the brief's question and five
  kinds answered here, one line per kind under the summary's review line, `<1–5>: none — <the check holding it,
  file:line>` or the finding; a changed locator adds `scope: <the locator> — one match, inside <its block>,
  file:line` (a match outside the block the case means is a finding).

**Findings** as that section says (fixed → the command again, §2 "A fix after it"; answered → one line, the check
holding it, `file:line`); one round, the rest open in the summary. An `other:` kind a script could find → proposed
as a gate rule (a shared file: only on the user's yes); one only a reader can judge → no proposal. The run never
edits the gate, a rule or a skill for it.

## 7. Summary — the verdict first

`npm run verify` writes it: `reports/test-result.md` — the verdict, each red test with its verdict, the plan's
cases with this run's result, the TMS line, can-fail, the files changed, the time and the one next command, all
from the result files. Fill its `<…>`, drop a line that does not apply, and show it; never change a number, verdict,
row or command it gives, nor write one from memory (`02-guardrails.md` §Never fitted to the product). Its `<…>`:
**Report** — §4's address · **Blockers** · **Review** — §6.1 · **Independent review** — §6.2: the full one's
findings once `/review` is back, or the light one's five lines · **Tests removed** — what each was folded into ·
**Bugs** — each bug this run found: its ticket id once filed (§8.3 step 3), else "not filed" and where its text is.
A screenshot the plan proposes adds `screenshot of <state> proposed — /implement <plan> Layer: visual` to the
browsers line. No file (a plan-only run, §1, or the block says why) → the same shape by hand from the block.

- **In the TMS** — basis `test-cases` only. The file's `mark Automated` cases passed in this run with every
  scenario tested; one the TMS already shows Automated (loaded at planning) leaves the list. A write: ask "Mark <n>
  cases as Automated in <TMS>? 1. Yes · 2. Not now", only when its MCP or API can; else the line says what to mark
  by hand. **Manual case corrections** are never written to the TMS without the user's yes.
- **What only the engineer can give** — a case blocked on something the tests can neither read nor make but the
  user can give once: one message right under the summary, cheapest first, saying where the tests already looked
  (the *Not now* line's `searched:` tail). Stand data asked for or re-checked (a later pass, a "ready" reply) → `npm
  run stand:find` first, as the tail names it: found → no message, the case is written; still nowhere → its fresh
  `searched:` tail and the message:
  - **a fact from another system** (`data-and-fixtures.md` §Facts only another system knows) — the fact, by case
    and system, to send back here; the answer goes into the plan's `Data:` with source and date, the case is
    written ({{pack:expect-stand-data}} checks the app against it);
  - **a stand item to prepare** — what it must be, and that it stays for the tests; named in the plan and the map
    once it exists;
  - **an account** (another role, a user without some right) — its entries prepared by `env:prepare` first, then:
    "**TC-408 needs another account: a user without admin rights.** Fill `<APP>_MEMBER_LOGIN` /
    `<APP>_MEMBER_PASSWORD` in `.env` (prepared empty) and reply ready — an account you have signed in with by
    hand." Then the setup skill §3.9; the case is written with {{pack:use-member}}.
- **Next** — the file's command. A product or rule change named meanwhile → `/plan <plan path> — <what changed>`.

## 8. Heal

Fixes the test, never the intended behaviour: this section orders the work, `code.md` §Healing says what is
allowed. **One or two red tests** (the summary's "heal the red tests: <spec>:<line> …") — read only §8.2, the part
of §8.3 or §8.5 its verdict needs, §8.7, §8.8 and §7. Still red → stop, its verdict in the summary. Three or more → §10.
A fix is written on its branch (`01-workflow.md` §A branch before the first file).

### 8.1 Explain a failure

Readable failures are built in (`code.md` §Failures explain themselves): never add failure helpers or a reporting
fixture of your own. Read `reports/run-summary.md` first — its ❗ table (`.json`: the same in data, `changed` what moved
under each test). Per failure: its verdict and cause, the check's name with expected vs received, the page and
background errors if any, what to check by hand, and the next step (heal here, a refresh, §8.3). "Merged
nearby" is where to start looking, never the verdict. Only explaining → stop there.

### 8.2 Evidence and verdict

The command, the error excerpt (no secrets), the spec path — by default the failures in `reports/run-summary.md`;
missing → ask once. **Read its trace before any change**: `npm run trace:read -- test-results/<its folder>` — its
steps, the page's requests and console errors on one clock, what each step changed on the page (`◦ page: + … · − …`,
from its aria snapshots; `--aria` the whole tree), up to where it failed. A test that never failed keeps no
trace: run it repeated with tracing on until it fails once. Name the cause from what the trace shows (the request that
answered late, the navigation that raced, the element another step covered), never from the error line alone. A verdict says where to look first, never what it is (its causes and first look: `code.md`
§Failures explain themselves):

| Verdict | Heal |
|---|---|
| Not a bug — the test needs fixing | a locator → §8.5; the smallest fix (§8.7) at that layer; no change-log line |
| Not a bug — the stand or its data | its second pass, read on its summary line, never timed by hand: no test change, say so; failed again for another cause → that cause's row. A lookup changed → `Data:` + a change-log line; data the map's `## Stand data` scripts make → the fix its check names, never in the test; a refused account → the team's to unlock, never the assertion |
| Not a bug — the product changed: refresh the plan | no test edit: `/plan <plan path> — <what changed>`, the finding as evidence (API: where it likely moved; screen: the text now shown) |
| The test changed since it last passed — check the test first | that change (`changed.test`) against the case: the test's mistake → §8.7; right → the product is next (`npm run product:changes`) |
| The product changed here — its ticket decides: a bug or intended | read the ticket and its comments (`changed.product`): intended → §8.4; not → §8.3 step 2 |
| No change found where it failed — a bug, or the stand's data or deploy | the step by hand on the stand, in a clean context: as the case expects → the stand's data; as the run saw → §8.3 |
| Not explained by the run — the agent decides | the step by hand on the stand: the behaviour differs → §8.3; a changed requirement → §8.4, an element renamed → its Page Object (§8.5), the right answer at another path (same fields) → the client's answer path and the plan's `Route:`, like a locator |
| The stand runs an older build — redeploy, then rerun | no heal: the change it needs (`changed.standOlder`) is not on the stand yet — redeploy, then rerun |
| Known bug came back — reopen the ticket | §8.3 "When it comes back": the step by hand |
| Known bug looks fixed — retest the ticket (green) | run it once more, alone; green twice → closed (`plans.md` §Known bugs) |
| Known bug — waiting for the fix | nothing |
| Unstable — passed on a retry or alone | §8.6 |

### 8.3 When the stand differs

One way for every place the stand differs from the case — a red test here or in triage (§10), a live check while
planning, a step that cannot be written as the case says. The agent does each step itself; people only say yes to a
tracker write and answer a question.

1. **Did the product change?** The verdict and `changed` (what moved under the test), `npm run product:changes --
   <app>`, the feature's tickets changed since the last green run (the map's tracker, read-only). A change that
   explains it → not a bug: §8.4, nothing asked.
2. **What do the sources say?** Strongest first, each quoted: the ticket that decided the behaviour (the story, the
   design it names) and its comments; the product's code at its default branch (`npm run case:texts`, `git grep`
   the shown text) and its own unit tests of it — a test named for the behaviour is the developers' intent; the
   requirements. As the stand shows → **the case is outdated**: a `## Manual case corrections` line with the quote,
   the test as the source says. As the case says → **a bug** (3). Silent, or two disagree → **a question** (4). A
   guess is no source: a case Blocked as a bug names a ticket and a product file in its `searched:` (`qa:gate`).
3. **A bug** — the map's tracker searched for an open one (the screen's text, the feature): found → its id. Else
   seen twice in a clean context (a new browser context; the exact page, item and role; waited at least the app's
   own retries), then its text in the plan's change log — Title · Environment · Steps (from a clean context) ·
   Expected (its source) · Actual (how long waited) · Network or cause when known · Found by (case, spec) — no
   personal data, a role or an item stands for a person. Row `not filed`. **Asked in the same run, before its
   commit** — once the targeted run shows the test grey at the bug's step, before the summary — so the tests, the row
   and the ticket's id go in one commit: one question per bug found this run, "File <title> in the tracker now? 1. File
   it · 2. Not now", asked once. **File it** → the ticket created through the map's tracker (its MCP or API; the
   type Bug, every field the tracker requires, its parent the ticket the plan names for the feature, else none) with
   the evidence by layer: UI and E2E — the screens the run kept (`Known bug — the screen <n>`, one per open page: the
   bug may be on another role's page; a known bug's expected failure takes no failure screenshot), a person's name on
   them covered; API — the failing check's message (the request, its status, the answer) quoted, secrets and
   personal data left out. No way to attach → the last message names the files to attach by hand. Then read back by
   id, the id into the row (`npm run known-bugs -- add … --ticket <id>`) and into the change-log line, and the
   summary's **Bugs** line names it. **Not now** → the row stays `not filed`, the text in the change log; asked
   again only when the user brings it ("file the bug of <case>").
4. **A question** — row `question: <what, of whom>`; asked in the run's last message with the quotes that disagree
   or the places found silent, answerable with a word — unless the plan's change log already holds its answer. The
   answer → a change-log line (who, when): as intended → the case corrected, the row closed; a bug → 3.

The row and its end: `plans.md` §Known bugs (`npm run known-bugs -- add | close`) — the test waits grey; green
twice → closed by its kind: a filed ticket once closed in the tracker, `not filed` → fixed before it was filed, a
question → step 1 (the product changed).

**When it comes back** — a row whose test passed in an earlier run on this machine (`state/known-bugs-fixed.json`,
kept by the run) no longer expects a failure: failing at its step again is red, "Known bug came back — reopen the
ticket", never grey. The step by hand: it fails → a filed ticket to reopen (the last message says so: the tracker is
written only on the user's yes), a row `not filed` or `question` gets its bug filed (step 3); it works → the test
or its data (§8.7). The file is per machine: a fresh clone or CI knows no earlier pass.

**After a regression run** — the run retests every known bug by itself (its ⏸ line: "retested: still fails at its
step"); the tracker it cannot see, so the agent that reports a regression run reads it before its last message —
reads only, never writes:
1. each row with a ticket's id — its state: closed while its test still fails at its step → one line "<ticket>
   closed <date>, the bug still shows on the stand" (the stand older than the fix, or the fix incomplete — reopening
   is the user's call);
2. each `not filed` row older than 7 days — the tracker searched by its text's title words: the same bug (the same
   screen, the same wrong result) → "Is <ticket> this bug?"; yes → its id into the row and the change-log line;
   nothing → "not filed, <n> days" again;
3. each Blocked case on a bug no test watches (the summary's "Blocked on a bug no test watches"; `npm run blocked`) —
   its ticket from the line, else searched as in 2: closed → the case may lift (§12); open or not found → the line
   stays, its ticket id written into it once known.

The last message: one line "Known bugs retested: <case> — <ticket | not filed> — still fails | looks fixed", then
the lines of 1–3.

### 8.4 Drift guard — requirement or technical?

`plans.md` §When the product changes decides: requirement drift → stop, back to the plan skill (`/plan <plan path>
— <what changed>`); technical → heal here. Never weaken an assertion to match undocumented product drift.

{{pack:find-the-real-cause}}

### 8.6 Unstable — classify the cause before touching anything

`code.md` §Flaky tests, in its order: confirm before the fix with `npm run test:app -- <app> <spec> -g "<title>"
--repeat-each 3 --retries=0` (never for a plainly red test), classify, fix only that cause at its layer (data
collision is the usual one for API), or quarantine exactly as it says, noted in the plan. Red only in a shuffled run
(`npm run test:shuffle`, the summary's 🔀 seed) → it leans on another test's data or order: the same seed reproduces
it (`npm run test:shuffle -- <seed>`), the fix is its own data (`data-and-fixtures.md`), never a fixed order.

{{pack:the-smallest-fix}}

### 8.8 Finish

1. Remove the scratch made while diagnosing (probe specs, scripts, dumps); say what was removed.
2. A behaviour or data change the fix made → the plan's case and a `## Change log` line (`npm run plan:log`).
3. **A stand quirk met on the way** (a list kept from an earlier load, a choice stored once a session, a layout at a
   narrow width) → one line in the map's `## Stand quirks` at once — what, where, how the tests deal with it — and
   the helper dealing with it says so in its comment: the next plan reads it, never a red run again.
4. The command again on the healed tests (§2 "A fix after it"), then §6.2 **Light**.

### 8.9 When it keeps coming back — harden

Only as `01-workflow.md` §Hardening rules allows; then:

1. **Trigger** — what recurs (a failure, flaky pattern, review finding, repeated mistake), its impact.
2. **Recurrence** — evidence it comes back; what is missing or unclear (a rule line, skill step, map entry, gate
   check, helper, diagnostic); project-specific or universal.
3. **The smallest hardening** — a line in the owning rule, a skill step, map entry, small helper, clearer
   diagnostic, §6.1 line, project doc, or nothing; a gate check or other shared file (`02-guardrails.md` §Shared
   code) proposed first, changed only on the user's yes.
4. **No duplicates or conflicts** — rules, skills, map, docs, helpers, §6.1 searched first; no broad rewrite or
   refactor for it; behaviour unchanged unless required.
5. **Report** — trigger, evidence, decision, files changed and why they prevent a recurrence, conflicts checked,
   `npm run qa:gate` when code or rules changed.

## 9. Coverage — a TMS suite

**Read-only**: no test run, no TMS or tracker write; the one file written is the suite's saved list. A case is
automated whole or not at all (its tester would still run a part).

1. **The suite** — the TMS folder link given (a case's link → its folder); else the feature's TMS; else one message:
   "Paste the link to the TMS folder whose coverage you want." Its cases (id, title) through the TMS's MCP or API —
   unreachable → ask for the folder's ids and titles — saved as `state/sources/suite-<folder>.json`: `{ "title":
   "<folder title>", "cases": [{ "id": "TC-408", "title": "…" }] }`. No TMS in the map, or plans without TMS ids →
   no suite file: each plan's own scenarios, never a substitute from tickets.
2. **The table** — `npm run suite:coverage -- --app <app> --table --suite state/sources/suite-<folder>.json` (the
   app whose `case link <app>` matches the suite): the counts line, the automated cases by proof, a row per case of
   the suite with its owners, last run, status (automated · to rework · inconsistent · not automated), **Proof** (how
   strongly it is proven, its weakest scenario's — `plans.md` §Routes "How strongly"; `undeclared: <rules>` → its plan
   does not say what they prove) and why not, grouped over 30 rows, the
   lines under it and one next command. Show it as it is; a row that looks wrong is the plan's or the tests' — fix
   them and print it again, never edit the table. A `Blocked` line dated long ago is worth a look: the next plan
   pass re-checks it. Automated cases proven only `consistency` or weaker whose figures people decide on (totals,
   counts, durations) → one line under it: a baseline period would check them exactly (`data-and-fixtures.md`
   §A baseline period). **Link unread** — a test whose case link is built in code: no case counts it until its link
   names the case number.
3. **In the TMS** — as §7 says, with their owners.

## 10. Triage the run

Every failure sorted, the tests' mistakes fixed, every changed expectation traced to its source; one message the user
answers yes / no.

1. **The run** — no link → this test home's last run (`reports/run-summary.json`); older than the run meant → say
   so, stop. A CI job link → the agent does not fetch CI runs: one message asks for the job's `reports/` artifact,
   unpacked here. Per failure (`tests`): verdict, cause, step, `plan`, `secondPass`, `changed` (what moved under
   it), `mergedNearby` (context only); `product` (the merges since the last green run); `stalePlans`; `slow`, a
   test unstable alone and `slowerThanUsual` (the 🐌 line: a request slower than its usual on this machine — the stand's
   news, said in the message, never a heal) need nothing. A spec changed since the run (git) → its failure may be gone. The map has a
   `## Stand data` check → it runs first (it only reads): red → the run is the stand's data, one message with its
   failed lines and the fixes they name, nothing sorted or healed; rerun once it is green (`data-and-fixtures.md`
   §Stand data the test home prepares). Evidence: the
   Allure result (`reports/allure/results/*-result.json`) and its `error-context` attachment. Reruns:
   `01-workflow.md` §Which path.
2. **Sort every failure by the report's verdict — evidence, never a guess**: the test changed → that change first:
   **the test's mistake**, or right and on to the product · the product changed here → its ticket is the source
   (step 3) · the product changed (API · screen) → the contract or page it names, the page live: **how**, fixed ·
   no change found / not explained (did not match · element not found) → the step by hand on the stand: **how**,
   **the test's mistake**, or **what** (step 3) · the test needs fixing → **the test's mistake**, healed (§8.5,
   §8.7) · the stand or its data, a known bug → no test change. ***How*** (a path, a locator, a label's case or spacing, where a field sits) is fixed on
   evidence; ***what*** (a step, a rule, a sum, a value) only with a source (step 3): `02-guardrails.md` §Never
   fitted to the product.
3. **What changed — the source before the verdict.** Every value or behaviour that differs from the plan is traced,
   strongest source first: (1) the feature's tickets in the map's tracker (read-only) changed since the test's last
   green run, their comments and the docs they link; (2) the product's code when its repository is at hand (the function that
   computes or formats the value); (3) its history, `git log -S<value or field>` and the ticket in the commit; (4)
   the stand, which shows what *is*, never that it is right. **A verdict cites its quote**: a ticket's field
   (`SHOP-412` acceptance criterion 3), a doc or product code `file:line`, a commit hash. A source not stating the
   value is none: never a verdict from a guess.
   - a ticket changed it after the test was written → **Product changed — <ticket>**: the plan first (the plan
     skill's refresh, from triage: the step, a `## Change log` line citing the quote, `## Manual case
     corrections`), then the test;
   - the app's rule is older than the test → **Test assumption wrong — app rule since <ticket or commit>**: the test
     and the plan line that stated it, the quote in the change log; a TMS correction when the case says the same;
   - no change in 1–3 → §8.3 step 2: **outdated case**, **a bug** (row `not filed`) or **a question** — asked in step 5.
4. **Do the work** — on the task's branch (`01-workflow.md` §A branch before the first file), nothing committed.
   *How* and the tests' mistakes: §8.7; *what*: step 3,
   each change in its own hunks so a "no" drops it cleanly. The touched tests: one `npm run verify` (§2); a fix that
   changed a check gets the **Light** review (§6.2).
5. **One message** — every line names its tests, every verdict its quote; empty groups left out. It ends a triage
   run, no §7 summary after it:

   ```markdown
   Run <date · link> — <n> failed: <a> fixed · <b> changed with a source · <c> to answer · <d> stand

   **Fixed** — <a moved path / a reworded label / the test's own mistake> — <tests> — <evidence>

   **Stand** — <tests> — <cause>, <passed on its second pass | failed again on its second pass | no second pass — why>

   **Changed with a source** (plans and tests refreshed; fix these cases in the TMS)
   - Product changed — <ticket>: <before> → <now> — <its field | file:line | commit> — <tests> — <case> step <n>
   - Test assumption wrong — app rule since <ticket>: <rule> — <its field | file:line | commit> — <tests>

   **Is this intended?** (sources silent or disagreeing — answer "1 yes, 2 no")
   1. <before> → <now> — <tests> — searched: <tickets, code, history>

   **Bugs, not filed** (text in the plan's change log — file them in the tracker? "1 yes, 2 no")
   1. <title> — <tests> — <source of the expected>

   **Known bugs retested**: <case> — <ticket | not filed> — still fails | looks fixed; then the tracker's lines
   (§8.3 "After a regression run"; a regression run only)

   Rerun: <n>/<n> green, no retry · gate passed

   Time: <the verify block's Time line>
   ```
6. **The answers** — **yes** → the plan and the test change (the plan skill's refresh, from triage, the answer as its
   source), the change-log line "confirmed by the user <date>"; TMS corrections listed for the user, never written
   there without their yes. **no** → a bug: §8.3 step 3, its row `not filed`; a yes to file it → the tracker, then
   its id in the row. **No answer yet** → the questions wait in
   `state/triage-<date>.md`; the next triage starts from them.

## 11. Escaped bugs — what the suite misses

For one feature plan: the tracker's bugs about it since the last check, each with a verdict — if it came back today,
would a test fail? — and the changes that would catch it, grouped for the user. The user names only the feature (a
plan path or name; none → one message asks). **Writes only** the plan's `- Escaped bugs:` header line: never a test, a
plan block or a TMS case; **the suite is not run** — every verdict comes from reading the code, and the report says
so. Best once a release.

1. **Tracker and period** — the map's tracker, read-only through its MCP or API (as §10 step 3); none reachable → one
   line, "escaped bugs need the tracker", stop. Bugs created since the date on the plan's `- Escaped bugs:` line (none
   → six months back), to today.
2. **The bugs** — 5–10 search phrases from the plan alone (its title, `## Scope` in-items, the pages, sections and
   tables its blocks name), in the product's words, never the plan's own names (rules, case ids, fixtures). One
   search per phrase: the project, bugs only, created in the period, in the tracker's own query language. Hits whose
   summary is plainly about something else set aside unread; the rest merged by id and read — those naming this
   feature's pages first — **at most 60**, the others named "not read". **Kept**: every bug a person would see on this
   feature, whoever found it and whatever its cause; a bug on a part another plan covers → dropped, counted "other
   features: <n>". A description, resolution or comment saying as designed, won't fix, duplicate, reverted or not
   reproducible → **not a product bug** (comments read when the tool can, else the verdict says "comments not read").
3. **Each bug's verdict** — the first that holds, top down; a bug of several defects takes its least covered one's:

   | Verdict | When | Why (evidence) |
   |---|---|---|
   | **caught** | a check fails on it — this plan's test or another's; a `specs/known-bugs.md` row | the test, `file:line` of the check |
   | **caught weakly** | a check covers that figure or state, yet the broken behaviour passes: a weaker proof than the bug needs (`plans.md` §Routes "How strongly"), or its branch never reached | the check's `file:line`, how the bug passes it |
   | **no case** | no case or plan block states the behaviour it broke | what one case would check |
   | **blocked** | the case stating it is in *Not now* | the *Not now* line |
   | **out of reach** | the stand never holds its state (another integration, seed-only data, a value made outside the app) | why, in a few words |
   | **not a product bug** | closed as designed, a duplicate, not reproducible, reverted | its state; a test asserting what that decision rejects → a flag |

   An open bug called **caught** → its test's last result (`suite:coverage` `lastRun`) is red; green → read the check
   again: the verdict is wrong, or the bug is not on the stand.
4. **The report** — bugs by their ids:

   ```markdown
   Escaped bugs of "<feature>" — <from> to <today>: <n> product bug(s) · caught <c> · caught weakly <w> · no case <m> · blocked <b> · out of reach <o> (+ <x> not product bugs, <y> of other features)
   Verdicts from reading the tests; the suite was not run.

   | Bug | State | What broke | Verdict | Why |
   |-----|-------|------------|---------|-----|
   | SHOP-826 | Done | The sales report counted refunded orders | caught weakly | {{pack:report-spec-line}} {{pack:report-rule-name}} — a refund counted in every figure still adds up |
   ```

   Rows ordered as the verdicts above. Then **the changes**, one group per change with the bugs it covers, most bugs
   first ("Changes: none" when every bug is caught or not a product bug): **new cases** (no case — a draft: title and
   1–3 steps with expected results, as the plan's blocks word them; the user adds it to the TMS, a later `/plan` pass
   plans it; layout or colour → one "visual" group: screenshot checks) · **stronger checks** (caught weakly — the
   check and what makes it catch the bug: data the test makes, a baseline period, the branch to reach; done by a
   refresh of the plan holding it) · **unblock** (blocked — the *Not now* line's next step) · **a person checks** (out
   of reach) · **flags** (a test asserting what a ticket's decision rejects — a question for the team, the test kept).
   Last, one line per search phrase with its hits, and the candidates not read; at most one next command.
5. **The header line** — on the task's branch (`01-workflow.md` §A branch before the first file), the last `- ` line
   under the plan's title, added or replaced; its date starts the next check:
   `- Escaped bugs: <today> — <n> product bug(s) since <from>: caught <c> · weakly <w> · no case <m> · blocked <b> · out of reach <o>`.
   No change-log entry (no case changed).

## 12. Recheck the blocked cases

A `Blocked` line is re-checked when its plan is next touched (`plans.md` §A later pass); a plan nobody touches keeps
its cases Blocked for good, after the account was added, the rule written down or the bug fixed. This takes every
plan's Blocked lines at once (or one app's), reads each against what its reason names and says which can be planned
again. **Writes nothing** until the user chooses; runs no test. When: `/blocked`, "recheck the blocked cases", the run
summary's "Blocked cases that may lift" or "Waiting on a known bug that looks fixed".

1. **The list** — `npm run blocked` (`-- --app <app>` for one app): every Blocked line, first those with a sign their
   reason changed — the case it waits on is Blocked no more, its known bug's row is closed, it waits on an account
   and the map's `## Auth` changed since its date. A sign is a reason to read the line first, never a verdict.
2. **Each line against what its reason names** — signed lines first, then the rest, oldest first; lines sharing one
   reason read once. Cheapest check first, no test run:

   | The reason names | Read |
   |---|---|
   | another case ("the same as TC-101") | that case's line or test now |
   | a known bug | its row in `specs/known-bugs.md`, its test's last verdict (`plans.md` §Known bugs) |
   | a bug no test watches (listed apart by `npm run blocked`) | its ticket's state in the tracker, read-only — the id on the line, else a search by the bug's words (§8.3 "After a regression run" 3) |
   | an account or a role | the map's `## Auth`, `npm run auth:check` |
   | a rule not written down | the documents the line names and the product docs, on their default branch |
   | stand data | the same `npm run stand:find` its `searched:` tail names, once per reason; with the map's `## Stand data`, its data too: covered now → can be planned; it could hold it → a line in its config, offered with its dry run, never asked of the engineer first |
   | what the tests cannot do (a job, a removal, a product limit) | the product's changes since the line's date (`npm run product:changes`) |

   A line whose `searched:` says `none (<why>)` and whose reason names nothing that changes is "still blocked"
   without a check, said so.
3. **One message** — **Can be planned again (<n>)**: case, plan, what changed, the evidence (a file and line, an
   answer, a commit) · **Still blocked (<n>)**: per plan the count and the oldest date; a reason found out of date is
   named here · **Only you can give (<n>)**: an account, an answer, data — cheapest first, one per reason. Then one
   question: which to plan again.
4. **On the user's word** — each chosen case goes back into its plan as a later pass does (`plans.md` §A later pass):
   a block, a `## Change log` line, then `/implement`. A still-blocked line keeps its `since`; one whose reason was
   out of date gets it corrected (`npm run plan:log` names the change). Nothing else in the plans changes.
