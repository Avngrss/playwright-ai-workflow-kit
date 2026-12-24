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

{{pack:hidden-action-example}}

## Setup and cleanup — the lowest mechanism that works

{{pack:lowest-mechanism}}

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

{{pack:mocked-route}}
- One source per case; needing two means two concerns — split the case or say why. One named exception
  needs no reason: real data with one load failed on purpose, then Retry, then the real rows shown.

## Nothing stays on the stand

{{pack:undo-steps}}
2. An undo that throws, answers 300 or more (404 aside — already gone) or takes over 10 s (40 s for all of a
   test's) is reported as `cleanup-failed` and left to the sweep — never a red test.
3. It carries the `AQA` marker.
{{pack:sweep-step}}

Never assume a shared account's state: an empty state or an exact count is `mocked` (UI), a persona the map
guarantees empty, or *Not now* `Blocked`. Count relative to what the test created ("one more than before").

## `stand` — finding what a case stands on

- Rich data comes from **one item named in the plan** ("QA project with reports"): the setup finds it by that
  name and checks it still has what the case needs. Finders live in `src/setup/<app>/`. Before a case is
  blocked for want of such an item, `npm run stand:find` searches every account and tenant
  (`plans.md` §Searched before blocked).
{{pack:stand-data-bullets}}
- What a test changes, in order of choice: data it creates itself → an item kept for the tests alone → a real
  stand item, registered with its lock (`specs.md` §Isolation). **A changed setting is put back**: putting it
  back is registered with {{pack:undo-update}} right after the change, under that
  item's lock.

## Stand data the test home prepares

Only when the map has a `## Stand data` section — a test home that prepares its stand's data with its own scripts,
a data check among them. Without the section nothing here applies.

- **Its data is a source like `stand`**, named in the plan's `Data:` with the item the section lists (`Data: stand —
  the kept shop "demo-shop": 12 orders a week, rolling`). Figures its config puts in a window are known in advance:
  a test may expect them **computed from that config**, never a number seen once.
- **A test never writes what the section's scripts make** (no database write, no reseeding from a test). Data a case
  needs and the section lacks is **a line in the config the section names**, offered in the plan's one probe question
  (the plan skill §5 "Searched before blocked", item 3): the script's dry run shown, applied only on the user's yes.
  A test's own data (made and taken back in it) stays as everywhere: `API setup` / `UI setup`, the marker, undo.
- **Its data check comes before a stand run is read**: the check red → the run's red tests are the stand's data, not
  the product and not the tests (the verify skill §8.2, §10) — one message with the check's failed lines and the
  fixes they name, nothing healed.

## A baseline period

Figures the app computes from stand data — a report's totals, a dashboard's counts, a duration — are checked at
best by adding up (`consistency`, `plans.md` §Routes "How strongly"): a rule wrong the same way in parts and total
passes. A closed past period whose figures no longer change gives them a known value — `exact`:
1. **Pick** a period that ended before today, small enough to check by hand (tens of orders, not thousands), on an
   item nobody changes back in time; `Data:` names it (`baseline period — the kept shop, March 2026`).
2. **Check** each figure against something other than the app — the source system, a count by hand of the rows it
   is made of. The agent lays the app's figures beside that evidence; the user decides and signs off. A figure only
   the app knows stays a `consistency` check — never the app's own answer copied as truth.
{{pack:keep-baseline}}
4. **When it fails**: the app changed how it counts (a ticket → a refresh: new figures signed off again, the reason
   in the plan's Change log), the stand's history changed (a late sync, a reset → stand data: {{pack:expect-stand-data}}), or
   a bug. A value never changes to turn a test green.

Not the visual baseline (a screenshot's approved image): always say "baseline period".

## Facts only another system knows

A ticket's parent in a tracker, a manager in an HR system: first fit, top to bottom —
1. readable through the app (API or page) → read it live, as `stand`; only the app's synced copy readable
   and the user accepting it → that copy, from another answer than the one the case checks, recorded
   `as <app> synced it from <system>, not checked in <system> (<why>, <date>)`;
2. creatable in the app → `API setup` / `UI setup`;
3. a steady fact a person can look up once → ask the user; record it in `Data:` with source and date; the
   test checks the app against it and stops with {{pack:expect-stand-data}} once it no longer holds;
4. a fact that changes every run → test access to that system (a read-only token in `.env`, the user's or the
   team's decision);
5. a product change exposing it — last.

None fits → `blocked`. Record the dependency in the map's §External systems: the app, the system, what the
app takes from it, the tests' access (`none` · `read-only — <ENV name>` · `through the app only`), and the
facts given by the engineer (`<plan> — <what>, <date>`).

## Sign-in setup — the map's ```auth block

Login is set up **once per app** by the setup skill: the app's ```auth block in the map's §Auth. The code
({{pack:auth-code}}) is the template's and reads only that block, which holds `.env`
**names** (`${NAME}`), never values. No block = login not set up yet. **The block's format, its steps, the
`api:` modes and roles: the setup skill §4.**

- **The template guarantees**: one sign-in per role per run, shared by all workers; sessions cached in
  `state/` until they near expiry, re-verified with `session check`; API specs sign in through a browser only
  in the `session-*` and `refresh-token` modes, once; a refused login is recorded and never retried
  (`02-guardrails.md`); a role requested before login is set up, or not listed, fails loudly; the login has
  its own time budget, so a failure says why, not "test timeout".
- **Several apps**: specs do not change — a spec's folder decides its app, sessions are kept per app and role,
  one app's broken sign-in stops only its tests.
{{pack:own-login}}
