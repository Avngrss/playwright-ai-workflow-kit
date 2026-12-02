---
description: {{pack:description}}
globs: {{pack:globs}}
alwaysApply: false
---

# Code

Read whole before writing new code; for an edit of existing code (a heal, a refresh, a triage fix), the
sections its changed lines meet.

{{pack:waiting}}

{{pack:checks}}

{{pack:checks-in-the-step}}

## One path, always run

- No `if`, ternary or `try/catch` choosing what the test does or checks — a test with two paths can pass on
  the wrong one. A table-driven `for` is fine.
- Nothing focused or skipped in a spec, locally too: no `.only` (`test.only`, `test.describe.only`) and no
  `test.step.skip` (`qa:gate` fails them). A test switched off for a missing setup is
  `test.skip(condition, "<why>")`.

{{pack:locators}}

{{pack:readable-code}}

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

{{pack:sorting-and-filtering}}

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

{{pack:the-allure-report}}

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
