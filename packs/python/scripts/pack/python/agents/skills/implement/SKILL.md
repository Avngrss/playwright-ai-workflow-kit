<!-- The Python pack's part of agents/skills/implement/SKILL.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:api -->
## 3. API

**API tests only** (the run is limited to API, or every scenario it writes is API-owned) — read only: §1, §2, this
section, §8; `specs.md` and `code.md` but their UI parts; `api.md`; `data-and-fixtures.md`; `live-app.md` only
its probes and §The screen map (its `Requests:` lines). Not read: §4, §5, `ui.md`.

1. **The contract** — statuses, fields and messages from the plan's API brief and the app's contract; one no source
   states → the case back to the plan as `blocked` (`api.md` §Principles).
2. **Clients** — a one-off request stays `api_request_context` in the spec; an endpoint group several tests use → a
   bound client (§7) with its answer schemas and answer paths (`api.md` §Bound clients, §Response schemas — `npm run
   api:types -- <app>` for the app's first client when its API row has a contract, and whenever the API changed). A
   call, its answer paths, a builder and a setup fixture are written from the screen map's `Requests:` lines
   (`live-app.md` §The screen map) and the contract, never a scratch probe for what they hold; a request missing
   there or not matching the contract → one probe, its line added.
3. **What a case stands on** — the item the plan names or a search cached per worker, checked with `expect_stand_data`
   / `stand_data_missing`; what two or more tests stand on is an app fixture (`data-and-fixtures.md` §`stand`,
   §Disposable data and what tests stand on).
4. **The spec** — `tests/api/<app>/<area>/<feature>/<feature_snake>_api_test.py`, only the scenarios no screen shows
   (a person's scenario never again "to check the data"), as `api.md` §Tests says, on the fields its route names —
   `answer = answer_of(…)`, then `assert answer.status == 201, answer.says` in the step;
   created data `AQA`-marked, `cleanup.undo(<client>.…_undo(…))` right after the create or change; a mutation with a
   documented error gets its positive and negative scenario, as planned; more roles → `@use(role="<role>")` per
   describe class (`specs.md` §Signing in).

<!-- pack:ui -->
## 4. UI

1. **Screens** — locators from the screen map the plan's walk wrote (`live-app.md` §The screen map); the browser opens
   only for an element it lacks or one that fails its first run, explored as `live-app.md` says (the role's saved
   session, the path the test walks, the test id, messages, requests, where a switch lands), the entry then corrected; nothing from exploration goes into code but locators, message
   texts and request paths.
2. **Page Objects and components** — reuse first; a missing screen → a Page Object, a block → the component decision
   (§7); opening, overlays and toasts as `ui.md` §Opening a page says.
3. **The spec** — `tests/ui/<app>/<area>/<feature>/<feature_snake>_ui_test.py`, reading as its case (`specs.md` §A UI
   test reads as its case, §Hooks): the plan's steps, one reader per checked block against its `shown_<block>(…)`,
   the class's autouse fixture only opening the page.
4. **The action's answer** (an `intercept` route) — taken in the spec in one line through `answer_to` / `answers_to`,
   the Page Object method handed to it (it never returns or checks the answer), with the route's `sent=`, `query=`,
   `has=`, `check=` and `status=`. A `no-request` or `screen-only` scenario listens to nothing.
5. **Messages** — `expect(toast_with(page, "<exact text>"), 'Message "<exact text>"').to_be_visible()` on the next
   line after the action, then the lasting outcome (`ui.md` §Who checks what). Every check is an `expect(…)` or
   `assert …, "<name>"` in the step, on what a reader returns (`code.md` §Checks in the step); one path, nothing
   skipped (`code.md` §One path, always run).
6. **Sessions and roles** — `@use(session="own")` / `@use(session="signed-out")` for a case that signs in, signs out
   or ends sessions, `@use(role=…)` on a describe class; the app's first sign-out test makes the one-time check
   (`specs.md` §Signing in).
7. **Data** by the plan's `Data:` (`data-and-fixtures.md` §Data sources); a new `disposable_…` fixture or any other
   fixture → §7 first. A sortable or filterable list → `code.md` §Sorting and filtering first.
8. **Browsers and phone** — `@cross-browser` and `@responsive` exactly as the case's `Tag:` lines say. The screens of
   step 1 get the probe of `live-app.md` §Browsers, phone, screenshots once more: a control or a phone change the
   plan's `## Browsers, phone, screenshots` does not name (a screen changed since planning) → no tag of your own; a
   `## Change log` line and one summary line — "found <what> on <screen>; add @cross-browser to #N?" — the user
   decides. A plan with UI cases and no such section → the plan skill first.

<!-- pack:e2e -->
## 5. E2E

1. **The plan** — `specs/e2e/<app>/<area>/<journey>.md`, missing → the plan skill §7. Only `ready to implement now`
   or `blocked`; blocked (a login, mailbox, payment or cleanup the plan marked missing) → say why, stop.
2. **Still a journey?** A page render, one form's validation or one click's feedback is a UI test — back to the plan
   skill, said plainly (`plans.md` §E2E journeys).
3. **Roles** — only those the E2E brief names, all in the map and ready (`specs.md` §E2E specs and several roles).
   A journey across apps is the plan's *Not now* `Blocked`, never a test.
4. **Screens** — reuse the area's Page Objects; a screen they do not cover gets its Page Object (§7) from the screen
   map, explored live only for what it lacks.
5. **The spec** — `tests/e2e/<app>/<area>/<journey_snake>_e2e_test.py`, as `specs.md` §E2E specs says (client calls
   only where the route allows).

<!-- pack:visual-checkpoint-layer-visual -->
## 6. Visual checkpoint — `Layer: visual`

A screenshot check of a stable state, asked by the plan or the user (`/implement` with `Layer: visual`), with an
**Approve baseline: yes | no** field (default **no**). When it is worth it, where it goes, `@smoke` never, stable
state, dynamic content, masks and baselines: `specs.md` §Visual checkpoints — this is the order of work:

1. **Worth it?** No appearance risk, no stable state, or a shot holding secrets, personal or random data → no
   checkpoint, say why; unclear value → none.
2. **Existing first** — the UI and visual tests, Page Objects, components and screenshot names already there; never
   a duplicate.
3. **Target and place** — the smallest stable target, a test of its own in `<feature_snake>_visual_ui_test.py`, never
   a screenshot inside the feature's UI spec; the state reached through the Page Objects and asserted functionally
   first.
4. **Dynamic parts** — in the rule's order; masks as `expect_screenshot(<target>, "<area|feature|component>-<state>.png",
   mask=<page>.visual_mask_targets)` (`src/reporting/visual.py`), the Page Object exposing `visual_mask_targets` for
   the plan-backed fields. Cannot be stabilised safely → the checkpoint is `blocked` or `postponed` in the plan.
5. **Run by the field**:
   - **no** — `npm run verify -- <app> <spec>:<line>`: a missing baseline reads "screenshot without a baseline" →
     report that approval is required; never update, keep or commit generated baselines (the spec's
     `__screenshots__/`); keep the failure artifacts or actual screenshots for review and give their paths.
   - **yes** — `npm run test:app -- <app> ui <spec> -g "<title>" --update-snapshots --retries=0`, report the created
     or updated snapshot files, then `npm run verify -- <app> <spec>:<line>` without; report both results.
   - All visual checks: `npm run test:visual`.
6. **Report** — target, scope and why; readiness checks, dynamic areas and masking, viewport and project; spec,
   screenshot name and tags; baseline status; commands and results (or what was not run, why, and the risk).

<!-- pack:support-pieces -->
## 7. Support pieces

- **A Page Object** — for a route, screen or navigation boundary a ready case needs, never for a block inside a page
  or "just in case" (`ui.md` §Ownership). Check `src/pages/<app>/`, `src/components/<app>/` and a shared
  design-system folder first: the route has an owner → extend it; pages built alike → their base. Locators live
  (`live-app.md`); written as `ui.md` §What it holds, §Opening a page and §Locators say; one fixture per page in
  `src/fixtures/<app>/pages.py`, taken by the app's `tests/<layer>/<app>/conftest.py` (`data-and-fixtures.md`
  §The chain); `visual_mask_targets` only with `@visual` checks. Verify the spec that uses it (`npm run verify`);
  report file, route, owner checked, components, fixture.
- **A component or not** — only for one of the three reasons of `ui.md` §When a component; the UI brief's
  `Components:` line records it. Ownership unclear → decide before any code, changing no file (`ui.md` §Ownership
  decisions and refactoring): read the specs using the block, the owning Page Object and `src/components/<app>/`,
  the live UI only when files do not settle it. Report the target, each candidate (owner, locators and actions,
  reuse and complexity evidence, root locator, affected specs), the decision, and for an extraction the minimal
  plan (files to create and update, what moves, specs, verification); removing an abstraction → a refactor on
  request.
- **An API client** — `api.md` §Bound clients: paths, methods, payloads and statuses from the contract and the
  plan's API brief, answer models and schemas as §3; one client class per API area in
  `src/api/clients/<app>/<area>_client.py` — extend it, never a second; bound in `src/fixtures/<app>/data.py` with
  `api_request_context` and `auth_headers`; another persona gets its own fixture only when a test needs it. Verify
  the API specs.
- **A fixture** — in the app's own `data.py` or `pages.py` (its tests' conftest taking it), never in the shared
  chain; asked for → make it, inferred from repetition → the recommendation block first, and wait for the user's
  yes; its questions all answered, named for what it provides, the lowest mechanism that works
  (`data-and-fixtures.md` §The chain, §Adding a fixture, §Never hide the action under test, §Setup and cleanup); a
  `disposable_…` fixture registers its undo with `cleanup.undo` (or has a `src/data/sweeps.py` entry). Verify the
  specs using it.
- **A builder, generator or dataset** — the same shape in two or more places, a payload with several required
  fields, or a field that must be unique (`data-and-fixtures.md` §Where data lives): search `src/data/**` and
  `src/setup/**` first; the shape from the contract (API) or the live form (UI); called directly, a fixture only
  when several specs reuse it; anything persisted cleaned up. Verify the specs using it (`npm run typecheck` first).

<!-- pack:answer-to -->
answer_to

<!-- pack:app-test-import -->
`src/fixtures/<app>/test.py` (`from src.fixtures.<app>.test import …`)

<!-- pack:case-links-call -->
`case_links(<folder>)`

<!-- pack:guessed-container -->
`locator("div").last`
