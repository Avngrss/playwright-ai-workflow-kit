# Project map

One map for this **test home**. Do not copy Playwright into sibling product repos.

Fill this file once. Feature plans only pick names that already exist here.
Never put passwords, tokens, or session JSON in this file.

## Test home

- this repo / folder is where tests, Page Objects, and Playwright config live
- sibling product repos (UI apps, APIs) are **targets**, not extra test projects

## Apps and services

| Platform | Name | Kind | Env URL name | Docs (Swagger/OpenAPI) | Notes |
|---|---|---|---|---|---|
| default | default-ui | UI | `UI_BASE_URL` | — | replace name with the real app, e.g. frontend |
| default | default-api | API | `API_BASE_URL` | (optional URL) | replace name with the real service, e.g. auth |

Add a row per extra app/service. Do not invent env names in specs. Docs column is optional —
when set, planning that service reads it as the primary contract source instead of guessing.

`Platform` is the kebab-case product slug (the app) that becomes the first folder level under
`specs/`, `tests/<layer>/` and `src/fixtures|pages|api/clients|data/…` (see
`agents/rules/00-project-map.md`). Feature plans only use platform slugs listed here.

**One app or many — the same layout.** Each app is a `Platform` with its own rows — its web app, its
API — and its own `.env` names (the first app keeps `UI_BASE_URL` / `API_BASE_URL`, a further one
uses `<APP>_UI_URL`, `<APP>_API_URL`). From the first app on it has its own Playwright projects
(`ui:<app>`), sign-in block (§Auth), fixtures (`src/fixtures/<app>/`), folders, report label and
tag, so adding an app adds rows, blocks and folders and changes nothing of another app.

## Auth

How tests log in: an ```auth block below, one per app — written by the setup skill the first time
it meets the app (it asks how the app logs in, explores it, verifies the login; format: the skill's
`agents/skills/setup/SKILL.md`). No block yet = login not set up. Only **names** of `.env` variables
go here, never values.

- one test account by default; roles (`roles:`, `default role:`) only when tests need users with
  different rights — added here and in `.env`, no code change
- one ```auth block per app, starting with `platform: <app>`; an app on the very same sign-in
  service (the same sign-in page host) says `sign-in like: <app>` and writes only what differs (its
  address, its client id, its own login and password when the shared account is not let in)
- `npm run auth:check` shows which login entries are still empty in `.env`
- optional, in an app's own block: `tenants: GET /api/<list> → id, name` — how the app lists the tenants an
  account opens (stores, projects, organisations): each entry's id and name fields, or
  `<list>[].id, <list>[].name` when the list is a field of the answer. `npm run stand:find` searches every
  account × tenant with it (`scripts/agent/stand-find.mjs`)

## External systems

Systems an app takes its data from that the tests do not drive themselves — a tracker, an HR or
finance system, a mailbox. Written by the plan skill when a plan first meets one, so the next plan
knows at once what the app cannot tell and what the tests can reach (the plan skill §5 "What the
tests can neither read nor make"). Not a list to fill in advance.

| App | System | What the app takes from it | The tests' access | Facts given by the engineer |
|---|---|---|---|---|

- **The tests' access**: `none` · `read-only — <ENV name>` (a token entered in `.env` by the
  engineer) · `through the app only`.
- **Facts given by the engineer**: the plans that hold such stand data (`<plan> — <what>, <date>`),
  so a changed fact on the stand is traced to the plans it breaks.

## App-wide behaviour

What the app does on its own on any page — overlays that pop up (a promotion pop-up, a cookie banner,
"what's new", "session expired"), the sign that a page has finished loading, and the attribute it marks
its elements for tests with (`test id:`, only when it is not `data-testid`; the test-id locator reads it). The
kit's skills record them here when they meet them; the kit's app-wide setup (`src/setup/`) closes the overlays on
every page and Page Objects wait for the ready sign after navigating. Specs and Page Objects never handle them.
Never a toast here: a toast after an action is the app's answer to it — tests check it
(the shared toast check), and a line here would close it before they could. One block per app, starting with
`platform: <app>`.

Two optional lines set the time zone and language the app's browser runs in — dates, weeks, months and
numbers on screen follow them, and the expected texts are formatted the same way
(the shared display helpers in `src/assertions/shared/`): `timezone: <IANA zone>` and `locale: <BCP 47 tag>`, written when the
app clearly serves one region. Without them **UTC** and **en-US** — the same on every machine and on CI.

`product source: <repo> [<folder>] [<ref>]` — where the app's own source is: the repo relative to the test home, a
folder in it (`.` = the whole repo) and the branch it is read at (default: its default branch, `origin/HEAD`) — never
the working tree. One line per repo, the web app first, then its API and services. `npm run product:changes` and
`npm run test:regression` read them for what was merged since the last green run; without them, or with the repo not
on this machine, nothing is looked at and the agent decides.

`alive:` — what "the stand is alive" means for the app, checked with no account before its tests (the template's
stand smoke, §Smoke): `alive: page <path>` (it opens — no 5xx, no network error — and shows something; `text "<text>"`
after it: shows that text) or `alive: GET <path>` (the API answers with no credentials; `→ <status>` after it: with
that status, e.g. `alive: GET /health → 200`). Several lines = all of them; none = the web app's address opens
(`page /`), or the API's for an app with no web UI. Write one when the address alone is no sign of the real app (a
proxy's page, a health address).

```app-wide
# dismiss: dialog "<text in the dialog>" by "<button>"
# dismiss: "<text the banner shows>" by "<button>"
# ready when: hidden "<loading text>"
# ready when: hidden role progressbar
# test id: data-test
# timezone: Europe/Berlin
# locale: de-DE
# product source: ../web-shop src
# product source: ../shop-api . origin/main
# alive: page / text "<a sign of the real app>"
# alive: GET /api/health → 200
```

## Stand quirks

What the stand does that a test must know and no case says — a list kept from an earlier load, a choice stored
once a session, a layout at a narrow width. Written here once, when a heal meets it (the verify skill §8.8), and
read by every plan into its `Data:` or a step (`plans.md` §Read the map first). One line each:

- <app> · <what the stand does> · <where> · <how the tests deal with it (the helper that does)>

## Stand data (optional)

Only when this test home prepares the stand's data with its own scripts (seeded records, rolling dated history,
items kept for the tests). Written by the engineer, read by the skills (`data-and-fixtures.md` §Stand data the test
home prepares), never written by them unasked. Leave it commented or remove it: everything works as without it.

<!--
- check: <the command that only reads and says what is missing, e.g. npm run data:check>
- prepare: <the command that makes the data; its dry run, e.g. npm run data:seed -- --dry-run>
- kept: <item> · <what it holds> — e.g. the shop "demo-shop" · 12 orders a week, rolling
- config: <the file a missing item or figure goes into, e.g. data/seed.json>
- rules: <what a test may expect from it, e.g. weekly totals computed from data/seed.json>
-->

## Playwright projects

Built by the kit's runner settings from §Apps and services — nothing to write here:

- per app, from the first app on: `smoke:<app>` (the stand check, runs first; the app's others depend on it),
  `sign-in:<app>` (the account checks, after it; nothing depends on them), `api:<app>`, `ui:<app>`, `e2e:<app>`,
  each taking only `tests/<layer>/<app>/` and waiting only for its own smoke (before the first app is set up:
  plain `smoke`, `sign-in`, `api`, `ui`, `e2e`)
- one app: `npm run test:app -- <app>` (every layer) or `npm run test:app -- <app> ui` (one layer); one
  layer of every app: `npm run test:ui` (`test:api`, `test:e2e`, `test:smoke`); everything: `npm test`

## Smoke

"Is the stand alive, and does each feature work at all?" — two parts, never stretched by roles:

- **Stand** — the template's stand smoke in `tests/smoke/` (never edited), per app: the app's `alive:` lines
  (§App-wide behaviour), with no account — a public app, an app with its own login and a machine with no
  credentials are checked the same way. Every other test of the app waits for it: a dead stand stops the run
  with one cause.
- **Accounts** — the template's sign-in smoke in `tests/smoke/` (never edited; skipped until login is set up;
  nothing for an app that signs in nowhere), per app: the first account signs in to the web app, the API accepts
  its session, a signed-out visitor is sent to sign in (an app open to visitors: on its `members only:` page).
  Nothing waits for it. A role whose credentials this machine's `.env` lacks is not run — its tests are skipped,
  and the run's summary names the account and the `.env` names to fill (on CI, and under `npm run auth:sign-in`,
  they fail). A further role's account: `npm run auth:sign-in -- <app> <role|all>`.
- **Features** — at most one test per feature, under the app's first account (a public app: signed
  out), tagged `@smoke` besides `@regression` (`plans.md` §Smoke). They run with `npm run test:smoke`
  and in the regression, in their own layer — a red one never stops the other tests. The list:
  `npm run test:smoke -- --list`.

## Regression scope

What the automated regression keeps — the plan skill holds every manual case to this list before planning it (a
case outside it stays manual: *Not now* `Postponed` "not regression: …"). The team edits it: add what this
product cannot afford to break (legal or payment texts, a public page's look), remove what it never needs. Never
a TMS folder's name or one flat priority on every case — the risk decides (`plans.md` §Regression scope).

- the feature's main path — a person can do what the feature is for
- a figure people decide on shown wrong (a count, a sum, a price, a date)
- data lost, overwritten or mixed between owners
- access given to the wrong person, or taken from the right one

How the TMS marks a case for the regression, when it does — a tag or a field's value (`tag "regression"`); the
plan shows where the mark and this list disagree, and the gate wants every marked case planned (`plans.md` §TMS
cases). `none` when the TMS has no such mark:

- TMS regression mark: none

## Test cases (TMS)

Where the manual test cases live, so a test written from a case links back to it. TMS-neutral:
each test carries the **full URL** of its case — `tms(<case id>)` in its annotation, one per case when cases
were merged, with `tms` made once per spec from the case folder (the app's case links) — and the report
shows it as a link. The URL is built from the app's template below (`{folder}`, `{id}`), never spelled
in a spec.
**Filled by the kit's skills, not by hand:** `tms` and an app's `case link` — from the first case
link of that app the user pastes (the plan skill offers a TMS link as a source). The skills read cases through that TMS's
MCP or API when one is available and never write to it without the user's yes. Each app keeps its
cases in a TMS project of its own, so each has its own line. No TMS → this section stays empty.

- tms: <Testiny | Qase | Azure DevOps | …>
<!-- case link <app>: the URL of one case of that app's TMS project, with {id} (and {folder} if the TMS needs it) — one line per app, e.g. "- case link crm: https://tms.example/p/1/cases/{id}" -->
- id format: <e.g. TC-<number>, DEMO-<number>>

## Tracker queue (optional)

Query the plan skill runs at start (read-only, through the tracker's MCP or API) to
offer the engineer's **own** open tickets as "what to cover" options — never a suggestion, only
what is assigned to them. Leave `query:` empty or remove the section to disable. Use the tracker's
native query language, e.g. `project: <KEY> assignee: me unresolved, newest first`.

- query:
- note: if QA work is tracked as a sub-task under the story (e.g. a "Testing" task), say so here —
  the skill then plans for the parent story, not for the task.

## Allowed tags

This table is the tag registry: the plan assigns a tag to a scenario only when it is listed here
and the scenario matches "apply when"; `qa:gate` rejects unregistered tags. No feature/area tags —
the folder carries the feature name (select by path, filter in Allure by the tree).

| Tag | Kind | Apply when |
|---|---|---|
| `@smoke` | scope | the template's sign-in check (`tests/smoke/`), and besides `@regression` the one test of a feature that proves it works at all — its main scenario, first account (§Smoke); `test:smoke`, on every deploy to QA |
| `@regression` | scope | every feature test (all of `tests/api`, `tests/ui`, `tests/e2e`), each test on its own; `test:regression`, nightly and before a release |
| `@wip` | quarantine | the test is not finished; needs a `wip: <reason>` comment above it |
| `@flaky` | quarantine | passes and fails on the same code and stand; needs a `flaky: <cause> — <ticket or plan note>` comment above it; runs only in `test:flaky` |

A tag says only when a test runs: every test has one scope (`@regression`) or a quarantine; the others only when
they apply. The folder says the layer (`tests/api`, `tests/ui`, `tests/e2e`) — no layer tag; the report reads a
test's Severity from its plan, never from the test.

Cross-cutting tags (properties that do not follow folders) are added here first, with their
"apply when", before any spec uses them — e.g. `@destructive` for tests that mutate shared data.

| Tag | Kind | Apply when |
|---|---|---|
| `@visual` | property | the test compares a screenshot with its approved baseline — volatile parts masked, the baseline approved by a person; `test:visual` runs only these |
| `@cross-browser` | property | a UI test whose risk differs by browser engine; it also runs in `firefox:<app>` and `webkit:<app>` — `test:cross-browser` |
| `@responsive` | property | a UI test whose layout or controls change on a phone; it also runs in `mobile:<app>` — `test:responsive` |

## Shared state (test locks)

The locks of tests that change or read something other tests see — registered here before a test
declares one (`qa:gate` rejects an unregistered lock); a real stand item under **Stand item**, exactly
as the app names it. How locks and stand items work: `specs.md` §Isolation and shared state.

| Lock | The shared state it protects | Stand item |
|---|---|---|
