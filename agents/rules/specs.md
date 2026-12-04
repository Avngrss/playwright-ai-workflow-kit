---
description: {{pack:description}}
globs: {{pack:globs}}
alwaysApply: false
---

# Specs

{{pack:the-shape-of-a-test}}

## Titles

- The outcome in one sentence, capitalised; no ticket ids, layer words or "should".
- A test from a TMS case is named after it: `<case id> · <the case's title as the TMS writes it>`
  (`TC-101 · Customer adds a delivery address`); a scenario of a split case: `TC-102 · S2 · A member cannot
  invite` — ≤ 8 words after `S2 ·` (the gate warns past 10). Never split by layer (`… — the server stores it` /
  `… — the account shows it`): one scenario, one test (`plans.md` §Layers).
- One test covering several cases takes the main case's title and links each. The test follows the case in
  meaning, not word for word: preconditions → role and `Data:` (fixtures), steps → {{pack:step-call}} in the case's
  words, each expected fact → one named check.

{{pack:steps}}

{{pack:a-ui-test-reads-as}}

{{pack:every-check-names-what-it}}

## One step proves one thing — once

- Drop a step re-proving the previous one: after "delete → reading it answers 404", "and it is not in the
  list" adds nothing.
- A step checks only this case's facts: "Open the tab" does not re-verify the header, buttons and headings —
  layout is its own case.
- A rejected request is proven by status and error code
  ({{pack:error-code-check}}), never the whole error body.

{{pack:hooks}}

## Tags and annotations — on each test

{{pack:tags-example}} — a tag says only **when** a test runs.

- No layer tag: the folder `tests/<layer>/` says it (the gate warns on `@api` / `@ui` / `@e2e` in a spec
  being written). Tags on a `describe` reach its tests.
- `@regression` on every feature test (all of `tests/api`, `tests/ui`, `tests/e2e`), each test on its own —
  or quarantine `@wip` / `@flaky` with its reason comment (`code.md` §Flaky tests). Without one a test never
  runs in `test:regression`.
- `@smoke` only on the one test the plan chose as the feature's smoke (`plans.md` §Smoke), besides
  `@regression`, on the test itself — never on a describe; a quarantined test drops it until healed.
- Any other tag is registered in the map's §Allowed tags with its "apply when" before a spec uses it — the
  registry lives there (`@visual`, `@cross-browser`, `@responsive` are). No feature, area, browser, engine or
  device tags: the folder carries the feature, Playwright projects carry the browser.
- No severity on the test: the report reads it from the plan scenario whose heading is the test's title (a
  journey's from its journey plan).{{pack:older-severity}}
{{pack:case-link}}
- A lock: {{pack:lock-option}} (§Isolation).

## Switched off or failing on purpose

{{pack:switched-off}}
- A known bug — filed, not filed or a question (the verify skill §8.3) — is a row of `specs/known-bugs.md`, never {{pack:expected-failure}} (`plans.md` §Known bugs).

## Isolation and shared state

- Tests are independent and parallel: no order, no state left by another test, no global mutable state.
{{pack:module-state}}

{{pack:describe-configure}}
- Some tests change something on the shared account others see — a UI state the app saves per user (a panel
  left open, a chosen view or sort), a widget showing only the newest entries, a real stand item (a
  project's settings, a profile). Every test that **changes or reads** it declares the same lock, and
  Playwright never runs those at once — across files, workers and projects; the rest stays parallel:

{{pack:locks-example}}

- A lock is registered first in the map's §Shared state (test locks): kebab-case, named after the state it
  protects, and for a real stand item its exact name in **Stand item**. The plan's UI brief names it
  (`Locks:`).
{{pack:shared-items}}

{{pack:signing-in-auth-as-role}}

{{pack:e2e-specs-and-several-roles}}

## Visual checkpoints — `@visual`

- A UI test comparing a screenshot ({{pack:screenshot-call}}) is tagged `["@visual", "@regression"]`
  (never `@smoke` — screenshots are environment-sensitive, `plans.md` §Smoke).
  Only where appearance matters in a stable state (forms, dialogs, empty, error or confirmation states,
  layout-critical blocks) — never for timestamps, random or user-generated data, ads, animations, videos,
  carousels, live counters, third-party widgets, uncontrolled lists, environment-specific content, nor just
  because a page exists. It never replaces a functional check.
- A checkpoint lives in the feature's own {{pack:visual-spec-file}}, tagged `@visual` — a check of how a
  state looks, never a second test of a scenario (the gate leaves such a file out of its one-test-per-scenario
  and route checks; a screenshot test linking the case in the feature's spec is a second test). It reaches the state
  through the Page Objects and checks it is ready first; the smallest stable target (a block, then a page, a
  full page only when justified), a clear screenshot name; several checkpoints when the state moves through
  meaningful steps, never after every action.
- A stable state: loaded, data shown, animations done, no overlay or spinner, the same project and viewport —
  never {{pack:fixed-wait}}. Dynamic content, in order: a state without it → deterministic data → mask only
  what is irrelevant to the risk → style overrides only when masking is not enough and the project allows.
  Never mask what is under test, never a broad mask, never update a baseline to hide noise.
{{pack:masks}}
- Baselines are created or updated only on the user's explicit request — never approved, kept or committed
  silently. By default: add the checkpoint, run it once, report a missing baseline. Asked to approve: run
  with the snapshot update, report the files, run again without it, report both results. A baseline is
  committed only once approved in the environment the regression runs in (same OS, browser, fonts, viewport,
  scale, theme, locale); an unexpected diff is investigated. A failure screenshot (`screenshot:
  only-on-failure`) is never a baseline and takes no mask. The gate runs no tests: `npm run test:visual`
  runs only `@visual`, and as UI tests they also run in `test:ui` and the regression.

## Cross-browser and responsive

Focused UI tests for a risk the plan documents — never the suite as a browser or viewport matrix, never API
or schema tests per browser, never E2E (`e2e:<app>` is desktop only; the tags select nothing there).
`@cross-browser` on the test itself also runs it in `firefox:<app>` and `webkit:<app>`; `@responsive` in
`mobile:<app>` — never on a describe, never without the plan's `## Browsers, phone, screenshots` naming the case;
`npm run test:cross-browser` / `test:responsive`, or `--with-browsers` on `test:app` (Firefox and WebKit installed
when missing). Never browser, engine, viewport or device
names as tags (`@chromium`, `@firefox`, `@webkit`, `@mobile`, `@tablet`, `@desktop`). Responsive checks are
functional (visible controls, menus, layout state); exact pixels only as planned visual coverage with a
baseline approved per viewport or engine; never browser or viewport setup hidden in a fixture.
