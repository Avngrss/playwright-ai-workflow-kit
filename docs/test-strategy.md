# Test Automation Strategy

<!-- The kit's own file: nothing here is filled in — the project's facts (apps, the stand's addresses,
accounts, the TMS) live in `specs/project-map.md` and `.env`. It describes principles and process for
the people working with the tests — the exact rules are applied by the kit's skills and checked by
`npm run qa:gate`. -->

How automated tests are planned, written, run and kept alive in this repository, and how they
relate to manual QA, stories and CI. For QA engineers, developers and leads.

Scope: the apps registered in `specs/project-map.md` — each with its own addresses, sign-in, smoke,
report and tag, its tests under its own folders.
Stack: Playwright (API, UI, E2E) in the language chosen at install — TypeScript (Playwright Test) or Python
(pytest) — Allure reports, one convention gate (`npm run qa:gate`). The rules below are the same in both.

## 1. Goals and principles

- **Regression safety on the shared stand.** Tests run against the stand `.env` points the map's
  addresses at (QA, dev, staging: the project's choice; another stand is other addresses) — never
  against feature branches or developer sandboxes.
- **Automation follows manual QA by one step.** A story is tested manually first (its test cases in
  the TMS — `specs/project-map.md` §Test cases — exploratory), accepted, and only then automated. Automation locks in behaviour already
  agreed to be correct; it does not discover it.
- **Every test earns its place.** It exists because a user needs that scenario to work, or because
  a breakage there is expensive — and its plan says which.
- **Pyramid, not a UI wall.** Rules, permissions and negatives through the API; what a user sees and
  does through the UI; a handful of critical journeys end to end. Each scenario is proven once, by
  the layer its failure would point at.
- **Grounded in reality.** Requirements are candidates; a case is written only after a live check
  on the stand. Drift from the documentation is recorded, never transcribed.
- **Traceable.** Every test sits in its feature's folder and links back to its story and, when
  there is one, its manual test case.
- **Readable by people who never open the code.** Test titles are outcomes, steps are what a person
  does, a failure says in plain words what was expected and what happened.

## 2. Layers and what belongs where

| Layer | Covers | Does not |
|---|---|---|
| **API** (`tests/api`) | what no screen shows: a rule's other inputs and boundaries, permissions per role, the contract, negatives with no screen of their own | drive a browser; replace checks of what the user sees; repeat a person's scenario "to check the data" |
| **UI** (`tests/ui`) | one page or screen: what renders, actions and the answer each action got from the server, dialogs, messages, role-dependent visibility | log in through the form (the session is a precondition); re-check server rules covered by API |
| **E2E** (`tests/e2e`) | one journey across pages or roles with a user-visible outcome | be a single-page check; hide the journey in a helper |
| **Smoke** (`tests/smoke` + one test per feature tagged `@smoke`) | "is the stand alive — does each feature work at all?" | more than one test per feature; roles of their own; stop the run for one feature |

A case is split into scenarios — each one obligation that fails on its own — and every scenario has
**one owner and one test**, decided by where its failure would point: the result on the screen where
the action happened → UI; somewhere else (another feature, role or app) → E2E; on no screen (another
input of a rule, access, the contract) → API. An E2E case names what it connects; with nothing to
connect it is a UI case. A UI test checks the answer its own action got from the server and what the
screen shows, so no API test proves the same thing again; a feature may have both layers, never the
same scenario twice. A case is automated whole — every scenario — or not at all.

### Proof — how strongly a test proves

"Automated" says a test exists; its proof says what a wrong answer still gets past it. Weakest first:
`display` (the screen shows what the server sent) · `structure` (fields filled, one row each) ·
`consistency` (parts add up to the total) · `invariant` (two answers agree) · `exact` (a value known
before the run: the test's own data, an outside source, a baseline period). Each rule a plan checks names
its proof; the coverage shows each case's weakest. Figures people decide on (totals, counts, durations)
are checked `exact` — on stand data against a **baseline period**, a closed period whose figures a person
signed off once — or the plan says why not.

### Coverage — how much is tested

The source given for a feature decides what enters its plan:

| Source | What enters the plan |
|---|---|
| test cases in the TMS | exactly those cases; gaps are shown, the engineer decides |
| a story or requirements doc | every documented rule and acceptance criterion |
| a confirmed bug | the result the bug says the feature should have; what it does now is noted, never checked |
| only a description | the user scenarios and risks found on the live stand, rated by value and risk |

Every case carries a value (main / frequent / rare scenario, or a risk), a severity (Critical /
Major / Minor — how bad a breakage is) and a priority (P1 / P2 / P3 — which failure to look at
first). P1 and P2 are written; P3 is recorded as "not now". Priority is for triage, not for
choosing a run: every feature test is regression.

### Smoke

Smoke is never stretched by roles. **Sign-in** (the template's check, per app, the first account
only, seconds) runs first; when it is red the app's other tests do not run, instead of failing by
the hundred. **Features** — at most one test per feature: its main scenario under the first
account, read-only or cleaning up, tagged `@smoke` besides `@regression` and marked in the feature's
plan. Many features → many such tests, never more per feature. They run with `npm run test:smoke`
and in the regression; a red one never stops the others.

### Tags

A tag says only when a test runs: its scope (`@regression`), a quarantine (`@wip` / `@flaky`) and
`@smoke`; `@visual`, `@cross-browser`, `@responsive` add their own runs. No layer, feature or area tags — the
folder carries them; select by path (`npm run test:app -- <platform> tests/ui/<platform>/<area>`). No severity in a test
either — the report takes it from the plan. A cross-cutting tag (e.g. `@permissions`) exists only when registered
in `specs/project-map.md` §Allowed tags with its meaning.

### Naming

A test title is the outcome in one sentence (`Adding a duplicate entry is rejected`); its steps are
what a person does, 2–5, the check step starting with **Verify**. No implementation words (API,
request, locator, payload, id) in titles or steps. Tests are independent and run in parallel; the
few that change a state other tests see on the shared account (a saved view, a "newest entries"
widget) declare the same lock, registered in `specs/project-map.md` §Shared state, and never run at
the same time.

## 3. Structure

```
specs/project-map.md                                apps, URL env names, auth, roles, tags — the single source of truth
specs/<platform>/<area>/<feature>/<feature>.md      the feature's plan: cases, what is not automated and why
tests/<api|ui>/<platform>/<area>/<feature>/         the feature's tests
tests/e2e/<platform>/<area>/                        journeys of an area
tests/smoke/stand.smoke.spec.ts                     smoke's stand check (the template's; the map's alive: lines, no account)
tests/smoke/sign-in.smoke.spec.ts                   smoke's account checks (the template's); a feature's smoke test is tagged @smoke in its own folder
src/                                           support code — clients, Page Objects, data, fixtures, reporting
src/data/sweeps.ts                             the marker sweep: what no undo journal knows
src/data/datasets/<app>/<feature>.baseline.ts  a baseline period: a closed period's figures signed off by a person — the exact check of stand figures
scripts/run-tests.mjs, auth.mjs                     running the tests (test:*, test:failed); the accounts (auth:check, auth:sign-in)
scripts/gate/                                       the gate (qa:gate, qa:rules): check.mjs and its rules by topic
scripts/agent/                                      what the kit's skills run: verify, plan:block, spec:draft, stand:find,
                                                    plan:not-now, plan:log, case:texts, product:changes, known-bugs, api:types,
                                                    suite:coverage, env:prepare, app:add
```

File names above are TypeScript's; Python keeps the folders and changes the names:

| | TypeScript | Python |
|---|---|---|
| a spec | `<feature>.<api\|ui>.spec.ts`, `<journey>.e2e.spec.ts`, `stand.smoke.spec.ts`, `sign-in.smoke.spec.ts` | `<feature>_<api\|ui>_test.py`, `<journey>_e2e_test.py`, `stand_smoke_test.py`, `sign_in_smoke_test.py` |
| support code | `src/<kind>/<app>/<name>.<kind>.ts` | `src/<kind>/<app_snake>/<name>_<kind>.py` |
| configuration | `playwright.config.ts`, `tsconfig.json` | `conftest.py`, `pyproject.toml` (pytest, pyright) |

Folders are by **feature**, never by ticket: stories come and go, features stay; tickets are links.

## 4. Process — from story to regression

```
1. The story is developed                                    (dev)
2. It is deployed to the stand and tested manually            (QA, test cases in the TMS)
3. It is accepted                                             (QA)
4. The feature's plan is written or refreshed                 (QA + the plan skill)
   from: the test cases / the story / a description → live check on the stand
   result: what will be written, what will not, and why — confirmed by the engineer
5. Ready cases are implemented, checked by the gate, proven able    (QA + the implement and verify skills)
   to fail, run once without a retry, reviewed independently, reported
6. Merge request → review → merge                             (QA + reviewer)
7. The tests join the smoke / regression runs in CI           (§7)
```

**Not stable or not deployed — not automated.** A feature missing from the stand, or contradicting
its requirements in more than isolated places, is reported as not ready; no plan is written. What
stays manual by design: exploratory testing, visual judgement, flows that need systems or accounts
we do not control, anything the plan marks "cannot be automated" with a reason.

## 5. Traceability

| Link | How | Visible in |
|---|---|---|
| story ↔ plan | the plan header carries `Ticket: <KEY>-…` | the plan |
| manual case ↔ test | the case id is in the plan; the test links the case URL | the plan; the report's links |
| epic ↔ area | an epic is a product area | folders; the report tree |

The manual case and the autotest are one row: written first by hand, then automated. The test
follows the case in meaning, not word for word.

**A TMS suite's coverage** is a table built fresh from the suite in the TMS, the tests' case links,
the plans and the last run: what is automated (each scenario by its owner, how it ended last time),
what is **to rework** (automated before scenarios had one owner: a scenario tested twice, to merge
into one test when its feature is next refreshed), what is not automated and why — blocked (and what
unblocks it), postponed, cannot be automated, planned but not written yet, not planned yet — with the
date each reason was recorded, and what is inconsistent (a part of a case written; the gate fails
it). It is shown at the end of writing tests and on request; the Allure report shows only what ran.
No TMS → each plan's own scenarios instead.

**Escaped bugs** (`/escaped-bugs`) — per feature, best once a release: the tracker's bugs about it since the
last check, each sorted by whether a test would fail if it came back — caught, caught weakly, no case,
blocked, out of reach, not a product bug — and the changes that would catch the rest. The plan's header keeps
the date and the counts, so the share the suite would catch is seen check after check.

## 6. Environments, roles and data

- **Environment** — the shared stand (§1); another stand is the same tests with other addresses in
  `.env`. Hosts and secrets come from `.env` / CI variables; their **names** are registered in
  `specs/project-map.md`, values never leave `.env`.
- **Roles** — listed in `specs/project-map.md` §Auth with the default role; the tests read them
  from there. A role is added or changed by editing the map and `.env`; a role missing from the
  map is never invented.
- **Data** — every test creates what it needs and puts back what it created or changed, with a
  recognisable marker in its name. Each undo is written to the run's journal (`state/undo-journal/`)
  before the test goes on, so the start and the end of every run put back what an interrupted run left —
  any app, no per-app list (an undo the stand keeps refusing is given up after 3 sweeps or a day, and
  logged); AQA-marked leftovers no journal knows are swept too. The CI templates do not
  keep `state/` between jobs: a CI job cut short is put back only by the marker sweep. A test never
  assumes how much data a shared account holds. A case is not called blocked for missing data
  before every account and tenant was searched (`npm run stand:find`) and a way to make it tried.
  What only the stand holds (figures other systems sent, history) is read and checked as strongly as
  §2 Proof allows; a missing item is reported as missing stand data, not a product failure. A state the
  stand cannot give honestly is shown with a faked server answer, and the test says so.
- **Accounts** — the test accounts of `specs/project-map.md` §Auth, one per role, their values in `.env`
  (names in `.env.example`). A stand others use too means runs on it must not overlap.
- **Same on every machine** — the browser runs in the app's time zone and language (UTC and en-US
  unless the map names others), test code in UTC, so a date check gives the same result on a laptop
  and on CI, at midnight and at a month's edge. Nothing outlives one test: no state at a file's top
  level (the gate checks), and a sign-in lock a killed worker left is released when the run ends.

## 7. Continuous integration

Without CI, runs are started by hand — `npm run test:smoke`, `npm run test:regression`, `npm run verify`
— one at a time on the stand. With CI: this repository, a runner with network access to the stand, secrets as
masked CI variables named as in `.env.example`, by this table:

| Trigger | Runs | Purpose |
|---|---|---|
| merge request | gate + smoke + regression of the changed area | keep conventions and touched features green |
| deploy to the stand | smoke, then regression (`@regression`, without `@wip`, `@flaky`) | is the stand alive; did the deployment break a feature |
| nightly, allowed to fail | `@flaky` only | keep quarantined tests visible (§8a) |
| manual | a chosen suite | on demand |

The report (Allure HTML, history between runs) is published with **restricted access**:
screenshots, videos and traces show real data from the stand. Runs on a shared stand are
serialised (by hand, one at a time; with CI, its lock on the stand).

## 8. Definition of done

A test is done when its case is ready in the plan and was live-checked; one `npm run verify` passed:
the gate, its check proven able to fail (red when the expected value is spoiled), one run on the
stand without a retry; a review that did not write it (a new chat, or the host's `reviewer` subagent)
found no way it passes while its
case is broken, or its findings were fixed or answered; it cleans up what it created; the report shows
it in the right place with readable steps; the plan and, when there is one, the manual case are
updated.

A failing test is first **healed** (locator, timing or data — the assertion stays); behaviour that
contradicts the plan goes back to planning. A requirement change is never "fixed" in the test: what a
test expects changes only with a quoted source — a ticket, the product's code, a commit — and without
one it is a question to the team, the test staying as it is.

### 8a. Flaky tests — detection, quarantine, exit

A flaky test passes and fails on the same code and stand. It is a defect of the test, the data or
the stand — never hidden with waits, retries in the test body or a softened assertion.

| Stage | Rule |
|---|---|
| **Detect** | Only the stand's errors are retried (no answer, 502–504, a dropped connection: once locally, twice on CI, smoke never); a pass on that retry is one "〰" line of the run's summary, not red. Any other failure is red at once. A new or healed test passes without a retry (`npm run verify` runs once with `--retries=0`); `--repeat-each 3` confirms a suspected flaky test before its fix. |
| **Heal** | Classify the cause first — timing / locator, data collision, the stand — and fix only that cause, keeping the assertion. |
| **Quarantine** | A cause that cannot be fixed now (it needs data, the stand or a team decision) → `@flaky` instead of `@regression`, with a reason comment (`// flaky: <cause> — <ticket or plan note>`; Python `# flaky: …`); it leaves regression (and smoke) and runs in its own nightly job. |
| **Exit** | 5 consecutive green runs in that job (or `--repeat-each 5` after the fix) → back to `@regression`, the fix noted in the plan. |
| **Never** | `@flaky` without a reason, a fixed wait, a `try/catch` (`try/except`) around an assertion, a quarantine older than two sprints without a ticket. |

### 8b. Known bugs — a test waiting on people

A test that fails on a known bug — filed, `not filed` yet, or a `question: …` the sources cannot decide — keeps its
expectation and its code. Its row in `specs/known-bugs.md` (test, layer, ticket, the step it fails at, since) makes the
run mark it: grey while it fails at that step, green with a "looks fixed" tag once it passes (the run's summary asks
to retest the ticket), red "known bug came back" when it fails at that step again after passing, red with the real
cause when anything else fails it. Green twice, the row moves to `## Closed` (`npm run known-bugs -- close`) — the history.

## 9. Reporting

Allure: a tree by platform → area → feature → API / UI, smoke and journeys as their own groups;
steps per test; severity; failures in plain text with the page, trace, screenshot and video;
links to the manual case and to a known bug's ticket. Product findings made while automating (missing test ids,
inaccessible controls, contract drift) go to the owning team as tickets — they are product issues,
not test issues.

## 10. Ownership

- The QA engineer who covers a feature owns its plan and tests; the plan's "not now" cases are the
  backlog of what the team must provide (accounts, data, decisions).
- `specs/project-map.md` changes only when a new app, role or tag is genuinely needed — every plan
  reads it.
- Conventions live in this file and the gate; a convention change comes with a gate change.
