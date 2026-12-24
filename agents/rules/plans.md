---
description: Feature and journey plans — the stability gate, the map first (stand quirks), sources and the live check, searched before blocked, scenarios with one owner and one route each, whole cases, rating, the regression scope, smoke choice, TMS cases and case drift, E2E journey plans, the plan body and status words (read by the gate), a big source planned in parts, one spec of about 15 tests, later passes and "to rework", confirmation, refresh vs heal vs triage, known bugs
globs: specs/**
alwaysApply: false
---

# Plans

A plan (`specs/<app>/<area>/<feature>/<feature>.md`; a journey `specs/e2e/<app>/<area>/<journey>.md`) lets
implementation not guess; writing it writes no tests. The plan is the source of truth for what is
automated — tests follow the plan, never the other way round.

## Stability gate — automation follows manual QA

A feature is automated once it is on the stand and accepted by manual QA (`docs/test-strategy.md` §1). Not
on the stand, the stand contradicting the requirements in more than isolated places (forms still changing,
whole blocks missing), or the user says it is in development → **stop**: say what was found, write no plan,
next step "come back when the feature is stable on the stand and accepted by manual QA". Isolated drift is
a `blocked` case, not this gate.

## Read the map first

- Targets use names already in the map; a missing app or service → ask its name and env URL name, add it.
- A session needed and no ```auth block for the app → the setup skill's sign-in first; never a mechanism
  invented in a plan.
- A role the user asks for that the map lacks → ask its slug, register it in the app's block. A role only a
  requirements doc mentions → no question: plan against the map's roles, one informational line on the case.
- Every role the cases use passes `npm run auth:check -- <roles>` before the confirmation; missing values →
  name the exact variables to add to `.env` and wait. A role without values → one `blocked` case per
  feature until filled, never variants that cannot run. A role with no account at all → `Blocked` after the
  search (§Searched before blocked); the account is the user's, asked once after the summary. Which
  registered role a pass covers is the user's call — ask only when genuinely ambiguous.
- `## Stand quirks` — what the stand does that a test must know and no case says: each one the feature meets goes
  into its plan's `Data:` or a step, never found again by a red run.
- `## Stand data` (optional) — data this test home's own scripts prepare: a source like `stand`
  (`data-and-fixtures.md` §Stand data the test home prepares). No section → nothing changes.

## Sources of truth

The coverage basis decides what **defines the set**; the other sources confirm, correct and expose gaps:

| Basis | What enters the plan | `Why` of a case |
|---|---|---|
| `test-cases` (a TMS location given) | those cases, each held to the map's §Regression scope (§Regression scope), as their scenarios (§TMS cases) | the case id |
| `requirements` (a ticket or doc) | every documented rule, AC and flow, plus the negative a rule's risk calls for (one per rule, not per field) | the rule (`AC-3`, "end ≥ start") |
| `value-and-risk` (the feature in words) | what the rating makes P1/P2 | the scenario or the risk |

Words alone mean "explore the app live" — never consult documentation the user did not give. No documented
spec → say so in the plan. Never a scenario no source, live app or contract grounds. An API collection
(Bruno) informs a plan but never defines it (`api.md`).

**Live check — docs drift; confirm every candidate before giving it a status** (`live-app.md`). **One walk**:
the screen map (`live-app.md` §The screen map) is read first, and on each screen the walk opens the elements
the case's steps touch and the requests it reads are added in the same pass — a screen a ready case uses is in
the map before the confirm table. A later pass or a refresh explores only what the plan and the screen map do
not hold yet (a changed screen, a new route, a case whose text changed, a re-checked `Blocked` line):
- UI: the real page by the case's own gesture; a documented block missing → `blocked`, drift noted.
- **Routes**, per action: the network requests — does it reach the server, its method, path and query, what
  it sent and what came back — decide the `Route:` (§Routes). **Twice where the app caches** (first open,
  reopen, a changed period): no request the second time → routed on the first only, the reopen `no-request`
  (its screen from the first answer).
- API: read the service's registered contract, a few real calls where it is ambiguous — status codes are the
  usual drift. A status or message no source states is never guessed — searched for (§Searched before blocked).
- A state cases change that other cases see → a lock (`specs.md`). An overlay or global spinner the test
  does not cause → the map's ```app-wide block, never a case.
- Every case's `Data:` and preconditions are proven on the stand before the plan is shown, each value the
  case names read first as a rule or an illustration (`data-and-fixtures.md` §Data sources).
- A probe that changes something kept or shared is asked of the user first (`live-app.md` §Probes).

## Searched before blocked

No case is `Blocked` — a rule no source states, data, an item or an account the stand lacks — before three
searches (the plan skill §5 "Searched before blocked"): **the rule** in the run's sources, docs and tickets (to
prove this case, never to add one) · **the data** in every tenant each map account opens — `npm run stand:find
-- <app> --in "GET <path with {tenant}>" --where "<what the case needs>"` — and the outside systems the tests can
read · **making it** (an API, an item kept for the tests alone); an account is never made — it is the user's.
Only a way tried now lifts the block. The reason — the step, what stops it, what unblocks it, cheapest first —
ends with ` · searched: <place> (<result>); …` or ` · searched: none (<why>)` where no search lifts it (a
declined probe, a case the user kept); `qa:gate` warns without it. Blocked as the product's bug ("possible bug",
"the stand is wrong") → the verify skill §8.3 first: its `searched:` names the deciding ticket and a product file
(`qa:gate` fails a line added without them).

## Layers — one owner and one test per scenario

**No expected result is proven twice** (`docs/Layer Routing Algorithm.md` §4–§6). A case (a TMS case, an AC)
becomes its **scenarios** — one obligation that fails on its own: "the address is saved and shown in the list"
is one, "another customer cannot read it" another. Each scenario has exactly **one owner** — its `Level:` — and
one test in that owner's folder, decided by where a failure would point:

| Owner | Where the case looks for the result | Never |
|---|---|---|
| **UI** (`tests/ui`) | on the screen of the feature where the action happened — the test checks the action's answer and the screen | another feature's screen; an API twin "to check the data" |
| **E2E** (`tests/e2e`) | somewhere else — another feature, role or app: the action here, the result there | a single-page check |
| **API** (`tests/api`) | on no screen: another input of a rule (other values, a boundary), access the page never tries (someone else's id, a call the page does not make), the contract, a file's content, a refusal with no screen of its own; two places showing the same figures; the answer itself — the fields a case reads in the browser's developer tools | a person's scenario written again |

- Several obligations → scenarios `S1`, `S2`, … — a block and a test each (`<case id> · S2 · <what it proves>`);
  a scenario may take several steps, each with its route. Never split by layer ("the server stores it" / "the
  screen shows it"), gesture, page, or a stand item proving the same rule.
- **The owner says its reason** — where the result is (`- Level: E2E — settings here, result in the cart`); one
  the user moved says so (`— the total is on the cart (the user's choice, <date>)`).
- Two scenarios, not one: the positive and the negative of an action whose contract documents the error; a
  form refusing before any request (`no-request`) and the server refusing (`api`). A rule's matrix (other
  values, a boundary, `401`/`403`) is API; the UI keeps one pass, plus a negative that differs on screen.
- A refusal met on screen (no menu item, a redirect, an error page) is that UI scenario's, the page's own 403 a
  bare route line (`intercept GET /api/reports → 403`). A download: the UI starts it; its content is API.
- An action the app answers with a message: `toast=text` (the exact words, the brief's `Messages:`) **and**
  what it left on screen (`list=value`) — the message alone never passes the case.
- **The answer itself** — a step reading it (DevTools, a response, a payload) is an *answer step*; the block
  says who proves it: `- Answer steps: <n> — API: …` (the answer's own fields — an API scenario of the case) or
  `— UI check: …` (the answer held to the screen — the block listens to it); a step only worded like one (a
  "payload limit" message on screen) is `— none: <why>`. Every step that reads the answer is listed.
  `plan:block --case` writes the line from the case; `qa:gate` fails it empty, naming an owner the plan does not
  have, or leaving out a step that reads the answer.
- **Owner check** — never a test for the sake of an owner, from evidence only: no API when nothing falls outside
  the screens · no UI without a screen · no E2E when no journey crosses pages, roles or services. A run limited
  to one owner that finds none → ask: drop the limit · stop; E2E asked, nothing crossing → ask: write it as UI
  scenarios · stop. The outcome → `## Owners`. An app with an API (its map row) and no API scenario says, for each
  place one comes from, why there is none — `none · other inputs: <why> · access: <why> · contract: <why>`, each a
  reason of a few words from the live check ("one role, no ids in the address"), never a bare "none"; `qa:gate`
  fails a plan without it.

## Routes — how each scenario proves its result

Each ready scenario has a `- Route:` line — one per step for a scenario of several (`- Route (step <n>): …`,
numbered as the case numbers its steps, kept when a scenario is split out; several under one number for a step
awaiting several answers). It is a formula `qa:gate` (`routes.mjs`) parses — the full syntax:
`docs/Layer Routing Algorithm.md` §7. It comes from the live check, shows in the confirm table, and implement
never changes it.

| Route | When | The test |
|---|---|---|
| `api <METHOD> <path> → <status>? <fields>` | an API scenario | {{pack:api-route-check}} |
{{pack:answer-to-routes}}
| `… → empty · read <METHOD> <path> → <fields>` / `… → empty · until <helper> → <fields>` | the answer is not the new state (204, 202, an echo, a job id) — a reload decides | one client read, or the registered helper, in the check step |
| `… → (query: … ·)? input · screen …` | the answer only feeds a later step (a list the browser then searches) | nothing checked on that answer |
| `no-request · screen …` / `screen-only · screen …` | the browser decides alone / the fact exists only on screen | nothing listened to |

- **Screen kinds**: `value` — a reader against `shown<Block>(…)`; `text` — exact words (a message, a label, a
  control's choice); `state` — disabled, hidden, checked, a count; `visible` — only that it appeared, never for
  fields the screen must show.
- **The answer's truth**: *case data* (the test made it, the case states it, a kept item's facts) — `has:`,
  the screen from `shown<Block>(caseData)` (`, answer` for what only the server knows); *stand data* — `check:
  <rule>`, a named rule of `src/assertions/<app>/` stating what the server could get wrong (parts add up, a
  period's bounds — never "the list has items"), its source and strength on `- Rules:`, its oracle (another endpoint)
  read by a fixture or the app's helper, never a spec step; only then the screen from `shown<Block>(answer)`. A
  baseline period's signed-off figures are case data (`data-and-fixtures.md` §A baseline period).
- A later step that shows more of an earlier answer — a reopen from the front end's cache, a value the browser
  works out of it (a masked card, a client-side total) — is `no-request · screen …`, its fields or `check:` on the
  route of the step the answer came in; `screen-only` holds only what no answer does (a message, a label) —
  `qa:gate` fails a `=value` token on a `screen-only` step after an `intercept` in a block being written. A step
  whose action is a label the plan's `## API brief` ties to a call ("Choose delivery" — `GET /api/delivery-options`)
  sends it: the gate fails it routed `no-request` / `screen-only`, and warns of an `intercept` on a step that only
  looks ("Check the total"). A `Route (step n)` names a step the block has.
- A field is its name in the answer (`error.code`, `items.sku`), never an index (`[0].code`), a value or words;
  the status stands right after `→`. `qa:gate` refuses either in a line being written.
- The path is evidence, like a locator: moved with the same fields → updated with the test, never a new
  scenario. A route the stand does not hold goes back to the plan, never into a changed check.

**How strongly** a scenario is proven — a second fact beside "automated", shown in the confirm and the coverage
(Proof). Weakest first:

| Proof | The check | What a wrong server still passes |
|---|---|---|
| `display` | the screen against the answer only | any wrong figure — the screen shows it faithfully |
| `structure` | fields present, a value absent, one row each, an order | wrong figures in the right shape |
| `consistency` | parts add up to a total inside one answer | a rule wrong the same way in parts and total |
| `invariant` | a relation between two answers (a month holds its weeks, before and after an action) | a rule wrong the same way in both |
| `exact` | a value known before the run: the case's own data, a kept item's facts, a baseline period, an outside source | nothing of what it compares |

A route's fields, status, `read` or `until` fields are `exact`; a `check:` rule is what its `- Rules:` line declares —
`` {{pack:rule-name-example}} (consistency) — PRD §Reports `` — (undeclared counts `consistency`; `qa:gate` fails it in a block being
written); no check of an answer → `display`. A scenario is as strong as its weakest check, a case as its weakest
scenario. **Stand figures people decide on** (a report's totals, a dashboard's counts, durations) want `exact` — a
baseline period or an outside source; `consistency` alone is said on `Data:` as a choice ("baseline period: none —
<why>").

## A case is written whole or not at all

A part of a case never leaves manual regression, so a test of a part saves no one work:
- every scenario's route proven on the stand → written, every scenario in this run; a step another case here
  proves (`Covered by #N`) keeps it whole;
- a step no owner can cover (an account or item missing, no delete, a person's eye) → the whole case to *Not
  now* `Blocked` / `Cannot be automated`, naming that step ("step 3: …") and what unblocks it — no test of its
  other scenarios;
- a scenario whose owner this run leaves out → the whole case *Not now* `Needs <owner>`.

`qa:gate` (`cases.mjs`, `routes.mjs`, `repeats.mjs`) fails the rest. A case may stay manual (too unstable, an
unreachable system or account, a person's eye, cost above value) — a *Not now* line with an actionable reason,
never silence.

## Rating (bases `requirements` and `value-and-risk`)

1. **Scenarios** — walk the feature live; write why a person comes here, in their words. Value: *Core* (why
   the feature exists) · *Common* · *Rare*. Every Core and Common happy path is P1.
2. **Risks** — every line gets cases or one word why not: access (who sees or changes it, someone else's
   data, anonymous) · rules (required, limits, dependencies, duplicates) · data integrity (created → shown
   everywhere, deleted → gone, edits persist) · calculations · states (empty, data, read-only, disabled) ·
   side effects. A check that is nobody's scenario has Value `—`.
3. **Priority** = Severity (`01-workflow.md` §Severity) × Likelihood — High (complex logic, drift found
   live) · Medium (ordinary CRUD) · Low (static display) — never below its scenario's weight:

   | Severity \ Likelihood | High | Medium | Low |
   |---|---|---|---|
   | Critical | P1 | P1 | P2 |
   | Major | P1 | P2 | P3 |
   | Minor | P2 | P3 | — |

P1 and P2 are written; P3 goes to *Not now* `Postponed` (`qa:gate` warns of a ready one), its reason those words alone
("P3, low value / low risk") — nothing searched, live-checked or drafted for it. Priority is for triage, never for choosing a run:
every feature case is `@regression`. A case another plan of the app already holds (same outcome, same screen
or request) → *Not now* `Covered by <that plan> #N`. More than ~8 API or ~6 UI scenarios for one feature
usually means variants of one rule rated apart — fold them. A mutation whose contract documents an error gets
a positive and a negative scenario. No schema-only scenario: an answer's schema rides on its call (`api.md`).

## Regression scope — what the suite keeps

**The regression keeps a risk, not a case list.** Every case, whatever the basis, is held to the map's
`## Regression scope` (none there → its default: the feature's main path, a wrong figure people decide on, data lost
or overwritten, access wrongly given or taken) and to what the suite proves already (`suite:coverage`, the app's
plans):
- in the scope, not proven yet → rated and planned as above;
- outside it (a text, a label, an order, a look, a convenience, a rare state the scope does not name) → *Not now*
  `Postponed` "not regression: <what it checks, ≤ 8 words>" — nothing searched or live-checked; the case stays manual;
- proven already → *Not now* `Covered by …`.

The rating orders what enters; the scope decides what enters at all — a text rated Major stays out of a scope that
does not name it. Never a reason by itself: a TMS folder's name or one flat priority on every case. More than about
5 cases of one story entering → one line under the confirm says why (§Confirm before any code). The TMS's own
regression mark (the map's `- TMS regression mark:`) decides nothing alone either, yet where it and the plan
disagree the user sees it (§TMS cases, "The regression mark").

## Smoke — one case per feature at most

Smoke = the template's sign-in check + at most **one** test per feature: one of its own cases (never a
separate smoke file), its main scenario (Core; a UI case when the feature has a screen), under the app's
first account (a public app: signed out), dependable (content *or* empty state, read-only or cleaning up after itself), tagged `@smoke`
besides `@regression`. None for an E2E journey, a role's own feature or a `@visual` test. No case fits → no
smoke, one line why.

## TMS cases

- The TMS is the map's §Test cases (TMS): `- tms:`, one `- case link <app>: <URL with {id}>` per app
  (`{folder}` when the TMS needs it; filled from the first case link of that app the user pastes, never
  guessed), `- id format:`. No TMS named → no case links, no coverage table. Unreachable → one line, fall
  back to the next basis and record the basis used. Read-only (`01-workflow.md` §Asking).
- Given a TMS location its cases **are** the set — one block each, or one per scenario (`### 1. TC-101 · <the
  case's title>`, `### 2. TC-101 · S2 · <what it proves>`); cases named by link or id → only those; a refresh
  loads only the cases the change touches. A loaded case is saved as `state/sources/<id>.json` and drafted by
  `plan:block --case` (§Plan body) in its own words — never typed: a typed block loses the case's words and its
  answer steps. The plan's header names its cases (`- Cases: <TMS> <links>`; `none` when it only links them —
  a new plan of TMS cases without the line fails); there `qa:gate` fails a new case block without `- Drafted
  from:` and `plan:block --tms` refuses a case. A priority word off the plan's scale
  stays the plan's choice until picked (`Priority: P1 | P2 | P3 (TMS: "High")`).
- **A folder's name is no reason to automate** — a story's "Regression" folder lists what to recheck around that
  story (often copies of cases the suite has); each case is held to §Regression scope like any other.
- **The regression mark** — the map's `- TMS regression mark:` (`none` → this bullet is skipped) names how the
  TMS marks a regression case (a tag, a field's value), and each loaded case carries it or not. Right after
  loading, the plan's header gets `- Marked: <every case of the set carrying the mark, as the TMS answered>` (or
  `- Marked: none`) under `- Cases:`, and each of them is planned — a block, or a *Not now* line with its reason;
  a later pass loading more of the set adds its marked cases. `qa:gate` fails a plan of TMS cases without the line,
  and names every marked case with neither. The mark is a person's choice, so it is never dropped silently, yet
  the scope decides (§Regression scope); where they disagree, a `## Manual case corrections` line by `npm run
  plan:log -- <plan> "<what changed>" --cases <id> --correction "…"`: a **marked case kept out** (*Not now*: not
  regression, Covered by, Cannot be automated) → `<id> — TMS mark: remove "<mark>" — <the Not now reason, ≤ 8
  words>`; an **unmarked case written** → `<id> — TMS mark: add "<mark>" — <the risk the scope names, ≤ 8 words>`.
  A marked case only Blocked keeps its mark (it waits, it is not cut). `plan:confirm` shows these lines as one
  table; the user keeps the plan's choice or the mark's, and moves the marks in the TMS by hand.
- **A set is never cut before the plan** — asked for the regression set of a folder, a run or a story's cases,
  the whole set comes through the plan with each case's steps read — never a list cut by titles in the chat
  first. The marked cases come in first; a case leaves only by a named reason (Covered by — the same outcome on
  the same screen or request; Postponed not regression; Blocked; Cannot be automated). A server's refusal of a
  direct request is never covered by the control a screen hides: they are two scenarios, API and UI.
- **Already automated**: a case linked by a test of another feature is *Not now* `Covered by <that spec>`,
  never written again (moving it here moves the existing test). A case whose title and steps match another
  id's is one case copied in the TMS: `Covered by <spec> — the same as <other id>`, and
  `## Manual case corrections` says "keep one in the TMS".
- **Case drift** — the stand contradicts a case: never silently rewrite or drop it. Ask once per plan ("Case
  drift"), listing each drift with its source (sought as triage seeks it, §When the product changes): (1) **the
  stand is right** — test what it does now, each correction under `## Manual case corrections` · (2) **the case
  is right** — `blocked` with the difference, `· searched: none (the user kept the case)` · (3) **the value is
  an example — test by the criterion** — `Data:` `case says "<value>" → <the criterion>`, the correction `data
  "<value>" → "<the criterion>"` (`qa:gate` fails such a block whose case the corrections do not name). Recommended: a drift with a source (a ticket, a commit) → 1; an illustration
  → 3; the rest → 2; an unclear value → none; drifts of several kinds → one question per kind. A correction the
  user chose is written by `npm run plan:log -- <plan> "<what changed>" --cases <ids> --correction "<case id> step
  <n> — <before> → <after>"` (with its change-log line).
- A step no owner can automate (a person's eye, a captcha, a device) → *Not now* `Cannot be automated`. A
  documented rule or critical risk no case covers → *Not now* `Gap`; the user decides.
- No step-by-step sync with the TMS; a changed expectation goes through the plan. **A suite's coverage** (on
  request, and after writing tests from TMS cases): `npm run suite:coverage -- --app <app> --table --suite
  <the folder's saved cases>` (the verify skill §9) — automated · to rework · not automated and why ·
  inconsistent (the gate fails these too).

## E2E journeys

A **full journey** across pages, roles or services — frontend, backend, persisted state — ending in a
user-visible outcome only it produces (an order placed → a manager approves it → the customer sees the
status). Not E2E: a page render, field visibility, one form's validation, one click's feedback, a navigation
check, a contract or schema check; with nothing to connect it is a UI case, said plainly. Few and high value:
one representative journey when lower layers cover the variants, no data matrices. The journey comes from
the user's own description ("from start to the final outcome, in a sentence or two"); steps are never
guessed. Status is exactly `ready to implement now` or `blocked` (no "ready if"); blocked, with what
unblocks it, when data cannot be created or removed safely, an external dependency (mailbox, reset link,
payment) is missing or unstable, a role is not in the map or has no `.env` values, or the final outcome
cannot be observed reliably. No cross-browser or responsive journeys: such a risk becomes a UI case.

A journey has a **journey plan of its own** — `specs/e2e/<app>/<area>/<journey>.md`, spec
{{pack:journey-spec}}: the plan body's shape without `## Owners`, `## Scope` and the
API and UI briefs — each block's `Level: E2E` names its owner, and its `## E2E brief` holds `Messages:` and
`Locks:`. The feature plan a journey case came from keeps one *Not now* line `Covered by <that spec>`; a case
moved out of a plan renumbers the cases after it, and every plan or map line naming its old place is updated —
`npm run plan:not-now -- <plan> <#> --status <status> --reason "<why>"` does both (a reference to the moved block
itself is printed for you to reword).
One app per test: a journey that must cross two apps is its case's *Not now* `Blocked`, naming both.

## Visual, cross-browser, responsive

Properties of UI cases, not layers, planned only for a risk found on the stand: `@cross-browser` —
engine-specific behaviour of a control the case drives; `@responsive` — layout or controls that change on a
phone (the case names what the phone shows and why the desktop viewport is not enough); `@visual` — a stable
state whose appearance matters (masks: name the fields in the UI brief, or `mask in @visual: none — default
empty state only`). They use the plan's statuses.

**Decided in every plan with a UI case, from evidence — never from memory.** The live check runs the probe of
`live-app.md` §Browsers, phone, screenshots on each screen the UI cases use, and the plan records one decision
per kind in `## Browsers, phone, screenshots` (the gate fails a plan with UI cases without it):

| Line | Yes when the probe finds | Then |
|---|---|---|
| `browsers:` | a native date, time, file, colour or range input, an editable or draggable area, or a custom widget the case drives (a date picker, drag and drop, copy to clipboard) | the case that drives it gets `@cross-browser` |
| `phone:` | at phone width (393 px) a control the case uses is hidden, moved behind a menu or covered (a sticky bar, a banner) — fields that only stack are no risk | that case gets `@responsive`, its steps say what the phone shows |
| `screenshots:` | a stable state the cases reach whose look matters (a form, a dialog, an empty, error or confirmation state) | a screenshot checkpoint proposed for after the tests (`/implement <plan> Layer: visual`) — the baseline is the user's to approve |

Each line names the cases (`#9 @cross-browser — the date of birth field is an input type=date`) or says
`none — <what was checked>`. The user can strike any of them at the confirm.

## Plan body

`scripts/agent/suite-coverage.mjs` and `qa:gate` (`plans.mjs`, `cases.mjs`, `routes.mjs`) read the case blocks
and *Not now* lines — keep the shape exactly. A new plan starts as `npm run plan:block -- <plan> --new --title
"<feature title>" [--ticket <id>] [--cases "<TMS> <links>"]` — this template's header and empty sections, its
targets and roles from the map; **each case block by command** — `npm run plan:block -- <plan> --title "<title>" [--tms <id>] [--owner API|UI|E2E] [--why "<≤ 8
words>"] [--role <slug>] [--tag <tag>…] [--rules "<source>"] [--steps "<step>" …]`, or drafted from a saved
source with `--case | --bug state/sources/<id>.json` (§TMS cases, §Known bugs) — `--rules` when a route names a rule
(`spec:draft` refuses a `check:` route without its `- Rules:` line); appended in this shape, its `<…>` and choices yours to fill
from the live check (`npm run spec:draft` refuses a block still holding one). A plan with a ready case holds no
`<…>` of this template anywhere — filled, or its line dropped; `qa:gate` fails one left.

```markdown
# <Area> — <Feature>
- Ticket: <KEY>-<number> | none
- Cases: <TMS> <the folder's or the cases' links> | none
- Marked: <the set's cases carrying the TMS regression mark> | none (only with the map's `- TMS regression mark:`)
- Review: independent <YYYY-MM-DD> — <n> findings, each fixed or answered (more than 8 ready scenarios)
- Escaped bugs: <YYYY-MM-DD> — … (written only by the verify skill §11; kept as it is)

## Owners
- this run: auto | api | ui | e2e
- found: UI <n> · API <n> · E2E <n> — <why each API scenario exists (another input of a rule, access, the contract) | an app with an API and API 0: none · other inputs: <why> · access: <why> · contract: <why> | an app without one: none: <why>>

## Scope
- in: / out:

## Feature Targets (from specs/project-map.md)
- UI app: <map name> / env <NAME> | none
- API service: <map name> / env <NAME> | none

## Auth (from map)
- auth as: none | action | precondition · role: <role from the map | none>

## Test cases
### 1. <The outcome in one sentence | <case id> · <the case's title> | <case id> · S<n> · <what it proves>>
- Level: API | UI | E2E — <why this owner: where the result is, ≤ 8 words> · Tag: @regression [@smoke] [@cross-browser] [@responsive] · Role: <role> · TMS: <case id | not yet documented | —>
- Route: <one line, docs/Layer Routing Algorithm.md §7 — e.g. intercept POST /api/orders → 201 · id, total · screen list=value, toast=text>
  (a scenario of several steps: one `- Route (step <n>): …` line per step)
- Value: Core | Common | Rare | — · Severity: Critical | Major | Minor · Priority: P1 | P2 | P3
- Why: <the basis in ≤ 8 words, starting main scenario | frequent scenario | rare scenario | risk | case TC-… | rule AC-…; an API scenario: what no screen shows — "another input of the cap">
- Status: ready to implement now
- Data: none | stand | baseline period | API setup | UI setup | mocked — <what; an illustration: case says "<value>" → <the criterion>>
- Rules: <each check: rule of the routes — `<rule>` (exact | invariant | consistency | structure) — where it is written: the case, the PRD, a doc> (only when a route names a rule)
- Answer steps: <n> — <API: the answer's own fields | UI check: the answer against the screen> (only when a step reads the server's answer itself)
- Preconditions: <what must exist | none>
- Steps:
  1. <what the person or the client does>
     - expect: <the observable outcome that proves THIS scenario — the answer's fields and what the screen shows, as its route names them>
- Cleanup: <what is removed and how | none>
  (a block from a bug ends with `- Seen: <its actual result> — <id> "<its title>": the bug's behaviour, never an expect`; no test checks it;
  a block from a TMS case ends with `- Drafted from: state/sources/<id>.json`, written by `plan:block --case`)

## Browsers, phone, screenshots (a plan with UI cases)
- browsers: <#N @cross-browser — <the control and why engines differ> | none — <what was checked>>
- phone: <#N @responsive — <what the phone shows> | none — <what was checked at 393 px>>
- screenshots: <#N <the state> — after the tests, Layer: visual | none — <why no stable state matters>>

## Not now
- <Title> · TMS: <case id | —> · <Blocked | Postponed | Cannot be automated | Needs <API | UI | E2E> | Covered by #N | Covered by <spec path> | Gap> since <YYYY-MM-DD> — <reason a QA engineer can act on; Blocked: the step that stops it, what unblocks it, then ` · searched: <place> (<result>); …`>

## Manual case corrections
- <case id> step <n> — expected "<the case>" → "<what the stand does>" | data "<the case's value>" → "<the criterion>"

## Change log
- <date> — <what changed> — cases affected: <names | none, new plan>

## API brief
- endpoints the routes name, statuses from the contract (the fields to assert are in each route)
- a call only setup, cleanup or a lookup makes says so right after it (`GET /api/shops — setup`); a contract call
  no case covers is a *Not now* `Gap` line naming it — `qa:gate` fails a call left only here; a family of calls is
  one line with a `<…>` part (`GET /api/reports/<section>`), covered when a route sends one of them

## UI brief
- page, actions, step names
- Messages: <action> → success "<exact text>" · error "<exact text>" | none
- Components: reuse <Name> · new <Name> (reason) | none
- Lands: <switch> on <page> → <page it lands on> | none
- Test ids: all present | missing on <elements> — <the locator kind used instead: role, label, text> (from the screen map)
- Locks: <lock> — <the shared state> — cases #N | none

## E2E brief (a journey plan)
- connects: <the features and roles the journey crosses — one app>
- journey steps, final user-visible check, why API/UI is not enough, setup and cleanup
- Messages: <action> → success "<exact text>" · error "<exact text>" | none
- Locks: <lock> — <the shared state> — cases #N | none
```

Status words, exact: `ready to implement now` · `blocked` · `postponed` · `cannot be automated`; E2E cases are
only `ready to implement now` or `blocked`. A *Not now* line keeps its TMS id and its first `since` date while
the reason stays. "Covered by #N" (another case here proves the step) and "Covered by <spec path>" (another
feature or a journey automates it) keep a case written; every other *Not now* reason keeps it out whole. The gate
refuses a new one whose `#N` is no ready block here, whose path is not in the test home, or whose `— the same as
<id>` no test of that spec links. A plan is committed: no person's e-mail, id or personnel number in it — "the run
account", `<customer>`; the value stays in `.env` or on the stand. A block
leaves for *Not now* by `npm run plan:not-now` (the blocks after it and every `#N` renumbered, the change log
kept as written); a `## Change log` line is added by `npm run plan:log -- <plan> "<what changed>" [--cases <ids>]`.

## One spec file — about 15 tests

A feature planned for more than about 15 tests is split into one spec per group of what they prove together (one
screen's main actions, a list and its counts, access, failures): {{pack:group-spec-file}} beside each other in the
feature's folder, each with its own fixtures' needs — a run, the gate and a review then read the group they touch.
The plan's `## Test cases` says which file each block goes to (`spec:draft` drafts into the feature's own file:
the test moves to its group's file before its steps are written).

## A big source in parts

A source of more than about 8 cases — or a plan that would hold more than 8 ready scenarios — is split before any
case is drafted, by what the cases prove together (one screen's main actions, a list and its counts, access,
failures, a journey), at most 8 scenarios a part: part 1 the main scenarios and the P1 cases, the P2 cases in the
parts after it. A pass drafts, live-checks and confirms one part; every later part waits in *Not now* as one line:
`- Part <n> · <what it proves> · TMS: <its case ids> · Postponed since <date> — part <n> of <m>, planned once part
<n−1> is committed`. Each part runs plan → implement → verify → commit (on the user's ask) before the next, in the
same session (the rules read once), as a later pass from its line: its cases drafted, the line removed, a
`## Change log` line naming `part <n> of <m>`. Kept test data is made by the first part that needs it. A part of 8
ready scenarios or fewer needs no independent review (§Confirm before any code); `qa:gate` fails a plan in parts
whose new ready scenarios outnumber 8 per part its change log names.

## A later pass

- Starts from what is automated: `npm run suite:coverage -- --app <app>`. A case `automated` (every scenario
  with its one test) is never drafted, written or rewritten again — but in a refresh, which edits the tests a
  change touches; one short of a scenario gets only that one. Show `npm run suite:coverage -- --app <app> --table
  --plan <plan>`.
- **`to rework`** — a feature written before routing (no routes, or a scenario tested twice; the gate warns)
  is reworked only in a refresh the user asks for, then **whole**: every ready case routed, every test checked
  against its routes, a pair merged into the owner's one test and the twin deleted (its spec too when emptied).
- Re-checks the `Blocked` lines first against what their reason names (a role now in the map, a block now on
  the page, a status now in the contract; a known bug's row closed or its test looking fixed, §Known bugs): lifted →
  back into the cases with a change-log line; still there → keeps its date. Say the outcome in one line. Every
  plan at once: `/blocked` (the verify skill §12).
- Nothing left → stop: no plan change, no code; give the one useful next step (heal a failed run, the run
  command, a refresh naming what changed).

## Confirm before any code

`npm run plan:confirm -- <plan>` prints the confirm from the plan: **Will be written** (each ready case without
its test — owner and why, its route in plain words, its proof, suite, priority, why it is needed), the Test data, Priority,
Smoke and Browsers lines, Already automated, **Not now**, and "Write these <n> now?" with the options that apply.
Show it in chat as it is — the user decides from this message alone — with its `<…>` filled: **Test data** in
plain words (the setups tried, exceptions by number — a faked answer, a setup proven in part, a kept object to
approve, an illustration tested by its criterion), **UI setup** (printed when a case makes its data on the screen) —
per case the endpoint or access it lacks, or why the screen is the honest path; a case of this plan already
checking that screen means `API setup` — and a smoke left out with its reason. A row it shows wrong is the
plan's: fix the plan, print it again — never edit the table. Added by hand:
- **Will be changed or removed (<c>)** — when the pass edits or deletes tests (a refresh, a rework): `Test | Spec
  | Change | Why`, `edited: <what>` or `removed — folded into #N | the twin of #N | the case dropped the step`,
  counted in the question's `<n>`. **A pass that only changes tests** shows the plan line and this table alone.
- findings outside this plan (a possible bug, a screen oddity, the UI brief's missing test ids when their locator
  is fragile — a finding for the developers) — a word about another plan's test only after running it with `--retries=0`.
- **case outdated: <text>** — first, `npm run case:texts -- <app> --feature <slug>` (the map's `product source:`, else
  `--repo <the product repo of its screens> [--path <its web app folder>]`) looks for each quoted text of the planned cases at the product's default
  branch. A text found nowhere: the case is likely older than the product — its source read, and when it says so a
  `## Manual case corrections` line before any test; a text the case quotes from data (a name, an amount) is
  missing by nature.

`plan:confirm` itself prints the *Not now* cases kept out as "not regression" as one group row, and — more than 5
cases entering — the line "<n> cases enter — <why each risk is in the scope>" for you to fill (§Regression scope);
with TMS mark corrections, the **Mark and scope disagree** table (`Case | TMS mark | Plan | Why`) and its question
(§TMS cases, "The regression mark").

**A plan of more than 8 ready scenarios is reviewed first** — the writer of a big plan does not see its own gaps:
`/review <plan>` in a new chat (Claude Code: the reviewer subagent), each finding checked against the plan, the
cases and the stand — a review is not a source — then fixed, or answered in one line; a choice only the user makes
goes into one question. Then `npm run plan:review -- <plan> --done "<n> findings, each fixed or answered"` writes
the header line `- Review: independent <YYYY-MM-DD> — …` and keeps the plan as reviewed in `state/reviews/`. A change
after that date → the review again, of what changed only: `npm run plan:review -- <plan>` names it (blocks new or
changed, the header, a brief, Not now lines) and gives the brief's "The plan:" line — the reviewer gets those blocks
and their cases, the rest stands reviewed; "nothing changed" → no re-review. The reviewer runs on a lighter tier of the same model family where the host lets
the caller choose: it only reads and judges. A plan in parts needs none for a part of 8 or fewer (§A big source in
parts). `qa:gate` fails such a plan, new on the branch or gaining blocks, without the line or changed after its date.

Only after "write them" does implementation start. After implementing, the plan matches the code: wherever a
test does or checks something other than the plan's step or `expect`, fix the case and add a change-log line.

## When the product changes — refresh, not heal

**Plan refresh** (the plan skill, a journey too) — an expected status or message no longer matches; a
control, field, step or endpoint was added or removed; a new expected outcome; the TMS, contract or docs
disagree with the plan; **a rule changed** (the gate's, a rule's, a review finding the user names); or the
failure's reason is unclear and may be drift:
1. `Blocked` lines re-checked first (§A later pass).
2. Evidence first — the user's words, a contract diff, a ticket, a triage verdict's quote, or, when nobody
   knows, the plan, the failing tests and the live app compared; from the TMS only the cases the change
   touches, by title. Only observed or documented differences enter; remaining doubt is `blocked` with the
   missing source.
3. Re-run the sources and the live check for the changed part only; per touched case: unchanged → leave ·
   changed → update (`blocked` when undocumented after the search) · breaks the changed rule → reworked to it ·
   gone → remove, noted · folded into another scenario → its block and test removed, that block's route naming
   what it took over · new → add, rated as usual.
4. One `## Change log` line per refresh, naming the change (`S2 folded into S1`). Ready cases with code: edit
   only their tests in the existing spec, never rewrite the file; tests of removed scenarios are deleted.
5. An owner the user names is refreshed first; still look at the others for side effects (a shared Page
   Object, a shared rule). A feature step that broke a journey: refresh the feature plan, then the journey.

**Technical heal** (one or two red tests — `/heal`, the verify skill's Heal) — the plan still holds: a locator
moved with the same behaviour, a right answer moved (the same fields at another path — the client's answer path
and the route, like a locator), readiness or timing, fixture, import or config wiring, a payload against an
unchanged contract, setup isolation (`code.md` §Healing). A heal that would change intent, expected text, a
status or the scope → stop and take the refresh path. Never heal requirement drift.

**Triage** (three or more red tests, or a CI run — `/triage`): every failure sorted by its verdict, each
changed value traced to a quoted source before any expectation moves (`02-guardrails.md` §Never fitted to the
product) — "product changed — <ticket>" → this refresh, its quote the evidence.

## Known bugs — `specs/known-bugs.md`

- Where the stand differs from a case — a red test, a live check while planning, a step that cannot be written as
  the case says — the verify skill §8.3 decides: the product changed → a refresh; the sources say what the case
  says → **a bug**; silent or disagreeing → **a question**. The expectation stays as the case and its source say,
  never bent to the bug, and the test's code is not touched.
- A bug's ticket (steps, expected, actual) as a source of coverage → one block proving its expected result:
  `npm run plan:block -- <plan> --bug state/sources/<id>.json` — its actual result is the block's `- Seen:`
  line, never an `expect`.
- One row per waiting test: `npm run known-bugs -- add <test or case id> --ticket <id | "not filed" | "question: <what,
  of whom>"> --step "<its step title>"` (a real test and one of its steps, else refused), and a change-log line in
  the plan. `not filed`: the bug's text is in the change log, and the map's tracker is written only after the user's
  explicit yes — then its id replaces it. A question's answer is a change-log line (who, when); a question is never
  asked twice. The ticket URL comes from the file's `ticket link:` line, never a spec. Never `test.fail`,
  `test.skip` or `@flaky` for it; the gate fails a row naming no test or missing its ticket or step.
- The run marks the test itself {{pack:known-bug-mark}}: grey "Known bug — waiting for the
  fix" while it fails at that step (the run summary's ⏸ line: "retested: still fails at its step", what it waits
  for, how many days); green with a `looks fixed` tag when it passes — the run is not failed for it, its summary
  lists it under "✔ Looks fixed — retest the ticket" and, nothing else to look at, ends with "retest the fixed known
  bugs: <spec>:<line> …"; red "Known bug came back — reopen the ticket" when it fails at its step again after it
  passed on this machine (`state/known-bugs-fixed.json`, kept by the run; a fresh clone or CI knows no earlier pass,
  and shows it grey until it passes once); red with the real cause when anything else fails it. "Looks
  fixed" → run it once more, alone: red → the test no longer catches the bug, heal it; green twice → `npm run
  known-bugs -- close <test> --how <fixed | fixed before it was filed | answered as intended | the product changed>`
  — a filed ticket only once the tracker says it is closed (still open → the row stays, the last message says it
  can be closed). The row moves to `## Closed` — the history, never removed — and the change log says so.
- **A bug no test watches is lost** — nothing tells when it is fixed. **A case the bug stops is written** and waits
  grey (its row above), not Blocked for the bug: its test fails at the bug's step until the fix, then the run says
  "Known bug looks fixed" by itself. **Blocked only when the bug hides what its later steps need** (the screen they
  act on never shows) — and then its *Not now* line names the row that watches the bug: the row's case id or its
  ticket ("unblocks: TC-101's bug fixed (known-bugs)"); `qa:gate` fails a Blocked-as-bug line added without one.
  A test leaving the suite takes its row with it: the bug goes to the tracker only — `specs/known-bugs.md` keeps
  its two tables, never a list of bugs without a test (`qa:gate` fails another section).
- **The cases waiting on it** — `known-bugs close` prints them, and a run whose known bug looks fixed lists them
  under its summary ("Waiting on a known bug that looks fixed"): the last message offers them, one line each, to
  plan again (§A later pass). The user decides; nothing is planned on their behalf.
