---
description: Test and support code — waiting for a state, every check in the step (answerOf, signedIn, toastWith, outOfOrder, itemsNotMatching), real expected values and what a route names, one path always run, locator priority, readable code, one home per kind (answer schemas and answer paths in the client) and no repeats, when an abstraction earns its cost, sorting and filtering checks, readable failures and verdicts, the run summary and its next line, the Allure report, flaky tests and quarantine, healing
globs: tests/**, src/**
alwaysApply: false
---

# Code

Read whole before writing new code; for an edit of existing code (a heal, a refresh, a triage fix), the
sections its changed lines meet.

## Waiting

- Never `waitForTimeout`. Wait for a state: a web-first assertion, a locator, a URL (in a spec — a Page Object
  waits for what the screen shows, `ui.md`), the action's answer the case takes as truth (the spec's
  `answerTo`, `specs.md`), the answer a Page Object's screen gives no other sign of (`whenAnswered`,
  `ui.md`), or a block that changes in place (`expect.poll(() => <page>.read(), { message })`).
- Never raise a timeout or retries as the only change.

## Checks

- Behaviour checks live in the spec's steps (§Checks in the step). Page Objects and components expose locators,
  actions and readers and never check; API clients compose and send requests and never check; an app's rule in
  `src/assertions/<app>/` returns what it found.
- Never weaken an expected outcome to make a test pass; never change it unless the plan changed.
- Check real expected content from the contract or plan, not shape — a status code, `Array.isArray` or
  `toBeTruthy()` alone passes when the response is wrong in every way that matters:

  ```ts
  expect(Array.isArray(body)).toBe(true); // weak — any array passes
  const addresses = await answerOf(customerAddresses.list()); // strong — the expected content
  expect(addresses.status, addresses.says).toBe(200);
  expect(addresses.body, "Addresses of the customer").toEqual(expect.arrayContaining([expect.objectContaining({ city: "Berlin", isDefault: expect.any(Boolean) })]));
  ```

  A structural check only when the plan has no known content yet (a brand-new account), saying so.
- Never a fake check (`expect(response).toBeDefined()`), never a `try/catch` around a check.
- Assert known values (the test's own data, a documented constant, a bound) — never re-implement the
  product's calculation; no defensive branches for what a check covers. Prove "created" by the test's own
  entity (its id, its `AQA` name), "nothing created" by no create request leaving the page — never by a
  shared list compared before and after.
- What a route names is what the test checks — the action's answer by `answerTo(…, { has | check })`, the
  screen by the token's kind — nothing more, nothing less; never a second read of what the answer held
  (`plans.md` §Routes). A stand-data rule says what the server could get wrong; one restating the answer
  ("the list has items") checks nothing. A `check:` rule returns what breaks it — a list, empty when it
  holds — and `answerTo` fails with that list; a spec calling such a rule itself expects the list empty:
  `expect(totalsAddUp(answer), "totals").toEqual([])`.
- A check finds its element by the test's own data (its `AQA` name) or inside one block (the dialog, the
  cart panel) — never a text searched over the whole page: a leftover or another run's row would pass it.
- A 5xx from the real server is never a case's expected result: it is a bug, filed. Only a mocked UI case
  shows one (`data-and-fixtures.md` §Data sources).

## Checks in the step

A check is an `expect` written in the test's own step — never inside a helper: a reader sees every check, and
a later change cannot weaken one the step does not show. Helpers read and find; the step judges:

| What is checked | The reader | The step |
|---|---|---|
| an HTTP answer (a client's call or the page's, `whenAnswered`) | `answerOf(…)` → `{ status, body, says }` (`says`: the endpoint, status, body; for a 401/403 session or rights) | `expect(order.status, order.says).toBe(201)`, then checks of `order.body` |
| signed in / sent to sign-in | `signedIn(page, app)` / `seesSignInForm(page, app)` | `await expect.poll(() => signedIn(page, app), { message: "…" }).toBe(true)` |
| a message after an action | `toastWith(page, "<exact text>")` | `await expect(toastWith(page, text), 'Message "…"').toBeVisible()` |
| order, filters | `outOfOrder(values, "asc")` / `itemsNotMatching(items, rule)` | `.toBe("none")` / `.toEqual([])` (§Sorting and filtering) |
| an app's rule | `rowsNotAddingUp(figures)` in `src/assertions/<app>/` — a value or what breaks it | `expect(rowsNotAddingUp(await table.figures()), "Rows whose parts do not add up").toEqual([])` |

Two checks stay in the call, named on the step's own line: the action's answer handed to `answerTo(…, { has |
check | sent | query | status })` and a stand-data precondition, `expectStandData(holds, { … })`. `qa:gate` fails
an app's rule that calls `expect` in a file not committed yet (warns on older ones) and warns on the older
`expectJson`, `expectStatus`, `expectAnswer`, `expectToast`, `expectSignedIn`, `expectSentToSignIn`,
`expectSorted`, `expectEveryItemMatches` in a spec being written — older tests keep them until changed.
`expect.arrayContaining` / `objectContaining` / `any` / `stringMatching` build an expected value; alone they
check nothing.

## One path, always run

- No `if`, ternary or `try/catch` choosing what the test does or checks — a test with two paths can pass on
  the wrong one. A table-driven `for` is fine.
- Nothing focused or skipped in a spec, locally too: no `.only` (`test.only`, `test.describe.only`) and no
  `test.step.skip` (`qa:gate` fails them). A test switched off for a missing setup is
  `test.skip(condition, "<why>")`.

## Locators

`getByTestId` → `getByRole` with its name → `getByLabel` → `getByPlaceholder` → `getByText` (stable, inside a block) →
CSS as a last resort; only in Page Objects and components, never raw selectors in specs (`ui.md` §Locators).

## Readable code

A reviewer reads top to bottom without scrolling back: **every line acts, checks, or is needed to do one of
the two.** Deviate only when a case genuinely needs it, saying why in one comment. Guide sizes in statements
(a smell, not a quota): API test ~15–20, UI test ~25, a step ~8, a spec file ~250, a Page Object ~150.
- **Comments say why, briefly — never history**: one or two lines, only where code cannot say it (a product
  quirk, a workaround and its reason). No dates, "confirmed live", "used to", "fixed after" — history goes
  to the plan's change log and git; no comment restating the next line; a class or fixture header at most
  three lines. Findings (an odd locator, a missing test id, stand drift) go to the change log, not the code.
- **Names carry the meaning** (`disposableAddress`, `startCapturingCreateRequests()`, `rowsNotAddingUp`) —
  no `data1`, `res2`, decoding abbreviations, never `helper`, `utils`, `data`, `manager`, `handleFlow`.
- **Nothing speculative or dead**: no method, type, option or helper "for later". An unused Page Object
  member fails the gate, an unused import, variable, parameter or fixture fails `tsc`, an unused export is
  warned — delete it. Code taken out of the suite is deleted (`01-workflow.md` §Cleanup).
- **Plain code**: a call or object fitting ~120 characters stays on one line, a longer one breaks once per
  argument; one statement per line; constants that matter to the reader (`NONEXISTENT_ID`) named at the top.
  Assertion literals list the fields proving the case, not the whole response. In API tests and support
  code: name the intermediate value (`const ordersWithoutItems = orders.filter(…)`, then the check); read the
  body, then pick from it — never `(await answerOf(…)).body.items.filter(…)[0]`; plain `filter`/`map`/loops,
  not `flatMap` tricks or `reduce` spreading objects; no tables of field-name strings (`row[count]`). Two or
  three variants: write the lines out; a table only for four or more, or one table driving several checks.
- Heavier code is justified for a table-driven `for` over variants of one rule, a Page Object method hiding a
  genuinely fiddly widget, or a short comment on a quirk a reader would otherwise "fix". In review each smell
  alone is *Minor*, *Major* when they make the spec unreadable.

## The spec owns the scenario

Action, then verification, visible in the test body. Reusable technical logic (parsing, comparison, polling,
request building) never lives as a local function in a `.spec.ts`:

```ts
// bad — the steps, actions and checks are hidden in a local function
async function runSearchScenario(catalogPage, query) { … }
// good — the scenario stays in the test
await test.step("Search for shoes", async () => { await catalogPage.search("shoes"); });
await test.step("Verify every result matches", async () => { expect(itemsNotMatching(await catalogPage.results.items(), namedShoes), "Results not named shoes").toEqual([]); });
```

The narrow exception: a helper used once in the same file, ≤ ~3 lines, hiding no action under test and no
parsing, sync or comparison. In doubt, it goes to its home.

## One home per kind

| Responsibility | Lives in |
|---|---|
| reusable checks, invariants, `shown<Block>` expectations, display helpers, stand-data rules handed to `answerTo(…, { check })` | `src/assertions/<app\|shared>/` |
| locators, actions, readers | `src/pages/<app>/`, `src/components/<app>/` |
| what a page sends or receives, when a test checks it | the spec: the action's answer via `answerTo` / `answersTo`, sent requests via `captureRequests`; other request patterns in `src/setup/<app>/` |
| preparing the browser before a page opens; stand lookups, multi-step preparation without teardown | `src/setup/<app>/` |
| payloads, form values, datasets, unique values | `src/data/builders\|datasets\|generators/` |
| an API area's requests, their answer schemas (`json(…, schema)`) and the answer paths the page sends (`answerPath("POST", …, schema)`); the app's types from `npm run api:types` (`contract.client.ts`) | `src/api/clients/<app>/` |
| what two or more tests stand on, disposable records, bound clients, a rule's oracle | `src/fixtures/<app>/data.fixture.ts`; made through the page (a `UI setup`) → `pages.fixture.ts` |
| logging (the only allowed console output) / redaction beyond `maskSecrets` | `src/logging/safe-logger.helper.ts` / `src/security/` |

No second helper for the same responsibility — extend the existing one. An assertion helper computes from
data the spec already has; its only request is its rule's oracle, handed in — one that fetches anything else
is no assertion helper.

## The same thing twice → one helper in its home

Written in a **second** test, the same preparation or check becomes a named helper in its home (a function or
method, below); a `Setup:` step two tests share is then an app fixture calling it (`data-and-fixtures.md`
§Disposable data and what tests stand on):

| The repeated piece | Its home | Example |
|---|---|---|
| a lookup or constant over one resource (an id by name) | that resource's client file | `searchOptions(criteria).category("Books")` |
| a default request body | the builder, called inside the client | `productSearch.search({ categoryIds: [id] })` |
| the answer's schema (`json<T>(…)` only in an app without generated types) | the client | ``json(request.get(`orders/${id}`, { headers }), order)``, no `answerOf<T>(…)` in specs |
| reading, acting on or addressing a page (its URL and query format) | the Page Object | `productSearchPage.open({ categoryIds: [id] })` |
| how a block shows data, a rule its figures follow — even in one test | `src/assertions/<app>/` | `shownDelivery(order)`, `rowsNotAddingUp(figures)` |
| a check used by 2+ specs | `src/assertions/<shared\|app>/` | `itemsNotMatching(…)` |

## No repeats

The same preparation, lookup or check in two places is one thing in its home — in specs, Page Objects and
setup alike. `qa:gate` fails two copied lines (within a file, between files of one app, out of shared code)
and the same `Setup:` step in two tests; lines that only look alike (a test's skeleton, look-alike checks, the
parts a Page Object composes) are not copies. The fix is the smallest clear abstraction in its home — never a
generic `utils` module, never a comment justifying the copy. Across apps, what no app owns has one copy in a
shared home every app imports. One manual case, one test (`specs.md` §Titles).
- **One way per operation**: once a helper exists every spec uses it — no hand-rolled variant beside it
  (`options.find((o) => o.name === name)!` next to `searchOptions(…)`).
- **No workaround for instability** in a spec: no fallback navigation, manual retry loops, broad `try/catch`
  swallowing a failure, or a comment explaining flakiness instead of fixing it.

## When an abstraction earns its cost

- Inline simple one-off logic. Abstract only when it improves readability, reuse, ownership, correctness,
  diagnostics or consistency — never speculatively — and never so that it hides the action under test, the
  main assertion, important behaviour, a setup risk or an open contract or product question.
- No helper for one trivial line, one obvious `expect`, one-off values or data, simple constants. A helper is
  justified when reused, non-trivial (parsing, normalizing, sorting, filtering, comparing), giving domain
  vocabulary, centralizing a contract-sensitive check or removing repeated technical noise; used once it is
  fine when it hides complex mechanics, suspicious when it wraps an obvious assertion.
- Assertion helpers return what they found, never `expect` (§Checks in the step); they never act, send requests, create data, hide the action, weaken a
  check or carry workflow logic, and are never named for action and check together (`sortAndVerify`,
  `submitAndValidate`, `createAndCheck`).
- Export only what is used outside its module. Ownership: a shared contract lives in a neutral shared file,
  not in one feature's (a user schema used by sign-up and sign-in); feature helpers stay with their feature;
  `shared/` only when genuinely shared. API and UI may check alike when each proves its own risk — never one
  helper hiding which layer means what. Where no shared home fits, two or three variants written out beat a
  clever generic utility.
- Specs hold small constants, local scenario cases, simple one-off checks, steps and calls to Page Objects
  and helpers — never reusable parsing, sorting or comparison algorithms, normalization, repeated predicates,
  response validation, generic helpers, builders or random data.
- **Cleanup triggers** (the verify skill's review; the fix is a refactor on request, `ui.md` §Ownership
  decisions and refactoring): an export nobody imports; a helper left after coverage shrank;
  a helper used once obscuring the scenario; a shared contract in a feature module; duplicated predicates;
  schema optionality contradicting an assertion; an assertion helper acting or preparing; a client, Page
  Object or component checking; a fixture hiding the action; a builder for one-off data; a component for a
  simple one-off block; methods for future tests. Recommend small batches — keep, remove, internalize, move,
  inline — never a mass refactor unless the architecture is clearly broken.

## Sorting and filtering

A fixed count or order on data the test does not control proves nothing. Prove the behaviour with the
template's `src/assertions/shared/sort-filter.ts` — never a comparison loop in a spec, the `expect` in the step:
- `outOfOrder(values, "asc" | "desc", { strict?, label? })` returns the first pair out of order and its
  position, or `"none"` (equal neighbours allowed unless `strict`): `expect(prices.length, …).toBeGreaterThan(1)`,
  then `expect(outOfOrder(prices, "asc"), "Prices: first pair out of order").toBe("none")`.
  `itemsNotMatching(items, { label, name, matches })` returns the names breaking the rule:
  `expect(items.length, …).toBeGreaterThan(0)`, then `.toEqual([])`. Both log what they inspected through
  `safeLogger` — never a console summary of your own. The older `expectSorted` / `expectEveryItemMatches`
  check inside: an older test keeps them until changed.
- Values are normalized first (prices and percentages as numbers, dates as timestamps, names lower-cased); in
  UI tests the reader returns text as shown and the app's display helper converts it
  (`src/assertions/<app>/display.ts`, `pricesOf(shown)`) — never `map` or `parseFloat` in the spec. A filter's predicate is wrapped once as a named
  rule in `src/assertions/<app>/` (`inStockOnly = { label, name, matches }`), never an `expect`, which the step
  hands to `itemsNotMatching`.
- Filtering: every visible item matches; a positive case has at least one result; a negative case asserts
  the empty state. Reset: controls and state back at baseline, not the exact original order. Paginated or
  virtualized lists: the loaded page only, unless the case is cross-page — never "the whole dataset is
  sorted" from one page. Exact counts or order only on controlled data (API-seeded, mocked) or when the count
  is under test. Sorting needs two distinct values on the stand, a positive filter a matching item —
  otherwise the precondition fails with `expectStandData`.

## Failures explain themselves

- Actionable: the action, expected vs observed, the endpoint, element or fixture involved — never a broad
  `try/catch` that logs and continues, never a generic message instead of the real failure. The spec
  contributes names only (`expect(x, "Add address button")`, `answer.says`: `/api/… answered 400` + the
  body); missing stand data fails through `standDataMissing` / `expectStandData`.
- The template adds (`src/reporting/readable-error.ts`, the `page` fixture): the call log dropped, the
  check's name first, Playwright phrases as sentences, long values by shape, codes and tokens in URLs masked,
  `Page: <url>`, **Background errors** (server 5xx, page and console errors — also on passing tests),
  "Messages the app showed", a new tab opened, "The shared session ended during the run".
- `src/reporting/failure-cause.ts` opens each failure with its verdict and ends it with what to check by hand
  — a hint for the first look, never the answer; a bug is decided by a retest by hand:

| Verdict | Causes | First look |
|---|---|---|
| Known bug looks fixed — retest the ticket | a test of `specs/known-bugs.md` passed | the ticket, by hand |
| Possible bug — retest by hand | check did not match · element not found · server error · request did not match (the page sent other data) · answer did not match (the server answered the action otherwise) · screenshot differs | the step by hand against the case (the Network tab on the action's request): as the run saw → a bug or a changed requirement; as the case expects → the test or its data; another element name → its Page Object |
| Not a bug — the product changed: refresh the plan | API changed (the contract no longer lists the path; a field the tests read is missing or retyped) · screen changed (the text the test looks for, reworded) — only under a committed test | the finding it names; the summary's "Plans to refresh" |
| Not a bug — the stand or its data | stand data · stand unavailable (no answer, 502–504) · sign-in or access (401/403) · out of time · cleanup | the item, page or request named; one sign-in by hand, never a retried password; restore the data or change the lookup; rerun once the stand is up |
| Not a bug — the test needs fixing | test code (a TypeError in the suite's code) · element not found in a spec not committed yet (its locator not proven on the stand) · screenshot without a baseline | the test's own frame; the locator, live |
| Known bug — waiting for the fix | a known-bug test failing at its step | nothing |

- Three colours only: green passed, red failed, grey a known bug still failing at its step; a pass on the
  retry stays green, marked unstable. Allure's Categories tab lists the verdicts in that order, split by
  cause, plus "Unstable — passed on a retry". A test the stand failed runs again alone after the run (its
  second pass): failed again → the stand; passed → the stand was slow, nothing to do.
- **The run's summary** — in the terminal, `reports/run-summary.md` (with what to check by hand) and
  `reports/run-summary.json` — lists possible bugs first, tests whose cleanup failed and the plans to refresh,
  and ends with the line to give the agent: one or two red tests → `heal the red tests: <spec>:<line> …`, three
  or more → `triage the run <link>` (`01-workflow.md` §Which path).
- Intentional output only through `safeLogger`; never secrets, tokens, cookies or full payloads.

## The Allure report

- `src/reporting/readable-allure.reporter.ts` (with `report-tree.ts`) fills every test — also one that failed
  before its body ran — from its path, tags and annotations: the tree `<App> › <Area> › <Feature> › API | UI ›
  test`, `<App> › User journeys (E2E) › <Area> › test`, `<App> › Smoke · is the stand alive › Sign-in` (in a
  smoke run the features' smoke tests appear under Smoke too); `layer` from the folder; the app as a
  `platform` label and tag (several apps → a report per app beside the all-apps one); `severity` from the
  plan scenario whose heading is the test's title (Major → Allure normal; an older test's `severity.<…>`
  annotation wins; neither → `@smoke` critical, `@regression` normal).
  `allure-playwright` records the project, describe title and tags; failure screenshots, traces and videos
  attach to the failed test; tooling labels are dropped.
- **Specs, Page Objects, clients and data never call Allure** (`allure-js-commons`, `allure-playwright`,
  `allure.*`) — only `src/reporting/` does. Links come from annotations (`tms(<id>)`, a known bug's ticket
  from `specs/known-bugs.md`); extra text is `testInfo.attach(name, { body: maskSecrets(text), contentType:
  "text/plain" })`; `test.step` is the step structure, never Allure steps.
- Every npm test script clears the last results first (`npm run test:app -- <app> [layer] [targets]`); `npm run allure:open`
  generates and serves, `npm run allure:report` only writes `reports/allure/html`. A feature's API and UI in
  one report → one command (`npm run test:app -- <app> tests/api/<…> tests/ui/<…>`). Never pass `--reporter`
  on the command line — it replaces the config's reporters and Allure results silently stop. History:
  `reports/allure/history.jsonl` (git-ignored), trends need two generates. The report shows real stand data:
  publish it with restricted access.

## Flaky tests

A flaky test passes and fails on the same code and stand — a defect of the test, its data or the stand,
never of the assertion, and never hidden by waits, retries in the test body or a softened check.
- `playwright.config.ts` retries once locally, twice on CI, the E2E project once, smoke never; a pass on the
  retry is reported unstable. A test written or healed now passes without it (`npm run verify` runs once with
  `--retries=0`). `--repeat-each 3` only confirms, before its fix, a test that passed on a retry or fails now
  and then — never a plainly red one.
- Classify, fix only that: **timing / locator** ("not found / not visible / detached", passes on rerun) → the
  right condition, a stable locator in the Page Object · **data collision** (fails only in parallel or twice
  in a row, "already exists", a wrong count, someone else's record) → unique disposable data, cleanup that
  verifies, the same lock for a shared state; "found X, which tests change" → take its lock or leave it out
  of the lookup · **the stand** (whole runs fail, every request times out, 5xx) → its second pass decides:
  failed again → no test change, rerun when the stand is up; passed → the stand was slow, nothing to do.
- **Quarantine** when the cause cannot be fixed now (it needs data or a team decision) or the test was flaky
  in 2 consecutive nightly runs: `@flaky` **instead of** `@regression` (a smoke test drops `@smoke` too) with
  `// flaky: <cause> — <ticket or plan note>` above it; it runs only in `npm run test:flaky` (nightly, allowed
  to fail). Exit: 5 consecutive green runs there (or `--repeat-each 5` after the fix) → back to
  `@regression`, the fix noted in the plan. Never a quarantine older than two sprints without a ticket.
  `@wip` works the same with `// wip: <reason>`. A test failing on a filed bug is not flaky
  (`plans.md` §Known bugs).

## Healing

Only when the plan still holds (`plans.md` §When the product changes). Evidence first: the command, the
error excerpt (no secrets), the spec, the run summary and the failure's verdict; a locator suspicion is
re-inspected live (`live-app.md`), never patched from a guess. **Allowed**: a locator in its Page Object, a
real readiness wait, a payload matching the documented contract, fixture wiring, idempotent cleanup, a right
answer moved (the same fields at another path: the client's answer path and the plan's route). **Forbidden**:
`waitForTimeout`, a timeout or retries as the only change, softening a check, a `try/catch` around a check, new
coverage, a guessed status or text, tidying files unrelated to the failure. "The test needs fixing" changes no
plan line. Done = `npm run verify -- <app> <spec>:<line>` green (`--can-fail` only for a changed check,
`02-guardrails.md` §Never fitted to the product). `npm run test:failed` only reproduces before a change.
