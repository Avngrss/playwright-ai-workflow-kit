---
description: {{pack:description}}
globs: {{pack:globs}}
alwaysApply: false
---

# Data and fixtures

{{pack:the-chain-and-an-app}}

## Never hide the action under test

A fixture creates an object, wires a dependency or does setup that is not under test — never the scenario
the test verifies, never a business flow, a check, a one-off value or a silent change of the app's state.

```ts
// bad — the test is about signing in, and signing in is now invisible
loggedInPage: async ({ page }, use) => { await new LoginPage(page).signIn(user); await use(new HomePage(page)); },
// good — the action stays in the test
test("A customer signs in with a valid password", async ({ loginPage }) => { await loginPage.signIn(customer); … });
```

A name needing a past-tense verb (`sortedCatalogPage`, `createdOrder`) is the tell. Name a fixture for what
it **provides**: `catalogPage`, `orders`, `disposableAddress`.

## Setup and cleanup — the lowest mechanism that works

1. disposable or unique data — no cleanup needed
2. the `role` / `session` options — auth as precondition (`specs.md` §Signing in)
3. fixture teardown — a reusable create + delete pair, runs even on failure
4. a `src/setup/<app>/` helper called from a fixture or the spec
5. `beforeEach` — shared read-only context only: open the page and wait for its loaded marker
6. `cleanup.undo(<client>.…Undo(…))` right after a create or change, in the spec
7. `afterEach` — rare, idempotent cleanup that fixture teardown cannot own
8. `beforeAll`/`afterAll` — almost never; only with `mode: "serial"`, one-time read-only bootstrap
9. `globalSetup`/`globalTeardown` — infrastructure only (the template's sweep)

Reaching for a higher number when a lower one fits is a defect.

{{pack:adding-a-fixture}}

{{pack:disposable-data-and-what-tests}}

{{pack:where-data-lives}}

## Data sources — one per case, named in the plan

The plan's `Data:` names the source; implementing never picks another — a different source goes back to the
plan. The source is **tried on the stand before the plan is shown**: what `stand` names exists now; an `API
setup` creates and removes one (`AQA`-marked); a `UI setup` reaches its last button with the saving request
answered in place (a probe, `live-app.md`) — state only the browser keeps (its storage, no request) that the
test makes itself is a `UI setup` with no probe and nothing to clean. Unproven → `blocked` after the search
(`plans.md` §Searched before blocked).

**Each value the case names, first: a rule or an illustration.** A rule value (a boundary, a status, an error
text, a value a requirement names) is tested as written. An illustration ("e.g.", the ticket's example, a plain
name) is never looked up as written: the data meets the criterion it stands for — found by it on the stand once
per worker, or made (`AQA`-marked, removed) — and the checks expect what setup returned; a filter or search by
it gets one item matching and one not. `Data:` says which (`stand — case says "Acme" → any brand with two
products`), never a silent swap. Unclear → asked once per value ("Rule or example"); a TMS case's illustration
the stand lacks → the plan's "Case drift" question (`plans.md` §TMS cases). Neither found nor made → `Blocked`,
asking for exactly that data ("a brand with two products, any name").

Then take the first source that fits:

| Data | When | Means |
|---|---|---|
| `none` | nothing needs to exist (a form, a page, a rejected request) | — |
| `stand` | what the case needs already exists | read live at run time; never "the account has N items" |
| `baseline period` | figures the app computes from stand data people decide on (a report's totals, a dashboard's counts, durations) — over a closed past period | the period's signed-off figures, checked exactly (`has:`) — §A baseline period |
| `API setup` | it must be created and an endpoint exists | fast, stable; the UI create flow gets its own UI case |
| `UI setup` | it must be created, no endpoint or no access; or it lives only in the browser | slower, honest |
| `mocked` | the state cannot be reached honestly (an empty list on a shared account, a server error, 500 items) | tests how the UI shows the state; the title says what is shown |

- `mocked`: UI specs only, only the response the screen renders — never in API or E2E, never a success answer
  of the action under test (a mocked "saved" proves nothing; its failure — a 500, then the error and Retry — is
  a case of its own), never inside a Page Object, component or client. `page.route` sits in the spec under
  `// mocked: <why the real state is unreachable>`; it matches the real request path as seen live, as a
  RegExp (`/\/api\/orders(\?|$)/` — a glob's `*` stops at `/`), and the test proves the route was hit (the
  handler counts its calls, checked after the action).
- **A mocked failure looks like the real one**: a server error is a 500 (or the status the case names), never
  a 503 (the client may retry it); a lost connection is `route.abort()`, never `setOffline` or throttling (the
  page may queue the save). A "saving…" state holds the real request until its check is done, then releases
  it; a request still held when the test ends is aborted, never released.
- One source per case; needing two means two concerns — split the case or say why. One named exception
  needs no reason: real data with one load failed on purpose, then Retry, then the real rows shown.

## Nothing stays on the stand

1. The test puts back what it creates or changes: `cleanup.undo(orders.createUndo(id))`,
   `cleanup.undo(profiles.updateUndo(id, before))` right after the change. The client builds that request as
   data (`UndoRequest`: method, path, body, label — no request sent); `cleanup.undo` writes it to
   `state/undo-journal/` (secrets kept by their `.env` name) before the test goes on, and sends it after the
   test as its role (or `{ as }`), newest first, also on failure. `cleanup.add(() => …)` only for what lives
   in this run (a tab, a route) — the gate warns on one that changes the stand. No `let id; try { … } finally
   { … }` for data.
2. An undo that throws, answers 300 or more (404 aside — already gone) or takes over 10 s (40 s for all of a
   test's) is reported as `cleanup-failed` and left to the sweep — never a red test.
3. It carries the `AQA` marker.
4. The sweep catches the rest, before and after every Playwright run (`npm run data:sweep` alone), for that
   run's apps only: first the undos the journal still holds — any app, nested entities and settings alike,
   newest first, nothing to configure — then the optional `src/data/sweeps.ts` entries (list path,
   `isLeftover` by the marker, delete path, `platform`) for data no journal knows. Kept: an undo younger than
   30 minutes or of a process still running, and an entity whose entry's `createdAt` (a field, or
   `timeInMarker(name)`) is that young — another run may be using it. An undo the stand keeps refusing is
   given up after 3 sweeps or once a day old, said once in the sweep log; a PUT/PATCH over a day old is
   given up unsent (it would undo later changes). The CI templates do not keep `state/`
   between jobs: a CI job cut short falls back to the marker sweep.

Never assume a shared account's state: an empty state or an exact count is `mocked` (UI), a persona the map
guarantees empty, or *Not now* `Blocked`. Count relative to what the test created ("one more than before").

## `stand` — finding what a case stands on

- Rich data comes from **one item named in the plan** ("QA project with reports"): the setup finds it by that
  name and checks it still has what the case needs. Finders live in `src/setup/<app>/`. Before a case is
  blocked for want of such an item, `npm run stand:find` searches every account and tenant
  (`plans.md` §Searched before blocked).
- **A kept item's facts** — what the plan records of an item only the tests use and change (its name, the
  children its setup gave it) is case data: a dataset constant, expected with `has:`, proven still there by
  `expectStandData` before the action. What people or the app change (a count, a status), and every fact of a
  real stand item, is read live.
- When it does not: the lookup throws `standDataMissing({ item, problem, needed, checkByHand })`, a
  precondition asserts `expectStandData(holds, { … })` (`src/assertions/shared/stand-data.ts`) — never a plain
  `Error` or `expect`; the report then sorts it under "stand data", not a bug.
- "Any fitting item will do" → search once per worker: `oncePerWorker(key, find)` (`src/setup/once.ts`),
  never a whole-stand scan in every test.
- What a test changes, in order of choice: data it creates itself → an item kept for the tests alone → a real
  stand item, registered with its lock (`specs.md` §Isolation). **A changed setting is put back**: putting it
  back is registered with `cleanup.undo(<client>.updateUndo(id, before))` right after the change, under that
  item's lock.

## A baseline period

Figures the app computes from stand data — a report's totals, a dashboard's counts, a duration — are checked at
best by adding up (`consistency`, `plans.md` §Routes "How strongly"): a rule wrong the same way in parts and total
passes. A closed past period whose figures no longer change gives them a known value — `exact`:
1. **Pick** a period that ended before today, small enough to check by hand (tens of orders, not thousands), on an
   item nobody changes back in time; `Data:` names it (`baseline period — the kept shop, March 2026`).
2. **Check** each figure against something other than the app — the source system, a count by hand of the rows it
   is made of. The agent lays the app's figures beside that evidence; the user decides and signs off. A figure only
   the app knows stays a `consistency` check — never the app's own answer copied as truth.
3. **Keep** them in `src/data/datasets/<app>/<feature>.baseline.ts` through `baseline({ scope, period: { from, to },
   signedOff: { on, by, how }, values })` of `src/data/baseline.ts` (`by` a role, never a name; `how` what they were
   checked against). `qa:gate` fails one without its full sign-off or with a period not yet closed. The test asks the
   app for that period and expects `has: <its values>`.
4. **When it fails**: the app changed how it counts (a ticket → a refresh: new figures signed off again, the reason
   in the plan's Change log), the stand's history changed (a late sync, a reset → stand data: `expectStandData`), or
   a bug. A value never changes to turn a test green.

Not the visual baseline (a screenshot's approved image): always say "baseline period".

## Facts only another system knows

A ticket's parent in a tracker, a manager in an HR system: first fit, top to bottom —
1. readable through the app (API or page) → read it live, as `stand`; only the app's synced copy readable
   and the user accepting it → that copy, from another answer than the one the case checks, recorded
   `as <app> synced it from <system>, not checked in <system> (<why>, <date>)`;
2. creatable in the app → `API setup` / `UI setup`;
3. a steady fact a person can look up once → ask the user; record it in `Data:` with source and date; the
   test checks the app against it and stops with `expectStandData` once it no longer holds;
4. a fact that changes every run → test access to that system (a read-only token in `.env`, the user's or the
   team's decision);
5. a product change exposing it — last.

None fits → `blocked`. Record the dependency in the map's §External systems: the app, the system, what the
app takes from it, the tests' access (`none` · `read-only — <ENV name>` · `through the app only`), and the
facts given by the engineer (`<plan> — <what>, <date>`).

## Sign-in setup — the map's ```auth block

Login is set up **once per app** by the setup skill: the app's ```auth block in the map's §Auth. The code
(`src/setup/auth/`, `auth.fixture.ts`) is the template's and reads only that block, which holds `.env`
**names** (`${NAME}`), never values. No block = login not set up yet. **The block's format, its steps, the
`api:` modes and roles: the setup skill §4.**

- **The template guarantees**: one sign-in per role per run, shared by all workers; sessions cached in
  `state/` until they near expiry, re-verified with `session check`; API specs sign in through a browser only
  in the `session-*` and `refresh-token` modes, once; a refused login is recorded and never retried
  (`02-guardrails.md`); a role requested before login is set up, or not listed, fails loudly; the login has
  its own time budget, so a failure says why, not "test timeout".
- **Several apps**: specs do not change — a spec's folder decides its app, sessions are kept per app and role,
  one app's broken sign-in stops only its tests.
- **A project's own login** (neither a form nor a token endpoint — a signed request, a client certificate, a
  custom handshake): `src/setup/auth/project.ts` provides `browserSession` and `apiHeaders` with roles and
  names from the block — no business flows, no credential in it; the user reviews it. `storageState` keeps
  cookies and `localStorage`, not `sessionStorage` — that needs `addInitScript` before `goto`.
