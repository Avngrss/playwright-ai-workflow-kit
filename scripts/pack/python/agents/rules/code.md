<!-- The Python pack's part of agents/rules/code.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
Test and support code — waiting for a state, every check in the step (answer_of, signed_in, toast_with, out_of_order, items_not_matching), real expected values and what a route names, one path always run, locator priority, readable code, one home per kind (answer models and answer paths in the client) and no repeats, when an abstraction earns its cost, sorting and filtering checks, readable failures and verdicts, the run summary and its next line, the Allure report, flaky tests and quarantine, healing

<!-- pack:waiting -->
## Waiting

- Never `wait_for_timeout` or `time.sleep`. Wait for a state: a web-first assertion (`expect(locator, …)`), a
  locator, a URL (in a spec — a Page Object waits for what the screen shows, `ui.md`), the action's answer the
  case takes as truth (the spec's `answer_to`, `specs.md`), the answer a Page Object's screen gives no other sign
  of (`when_answered`, `ui.md`), or a block that changes in place (`poll(lambda: <page>.read(), "<name>")`).
- Never raise a timeout or retries as the only change.

<!-- pack:checks -->
## Checks

- Behaviour checks live in the spec's steps (§Checks in the step). Page Objects and components expose locators,
  actions and readers and never check; API clients compose and send requests and never check; an app's rule in
  `src/assertions/<app>/` returns what it found.
- Never weaken an expected outcome to make a test pass; never change it unless the plan changed.
- Check real expected content from the contract or plan, not shape — a status code, `isinstance(body, list)` or
  `assert body` alone passes when the response is wrong in every way that matters:

  ```python
  assert isinstance(body, list), "Addresses"  # weak — any list passes
  addresses = answer_of(customer_addresses.list())  # strong — the expected content
  assert addresses.status == 200, addresses.says
  assert mismatches(addresses.body, contains([{"city": "Berlin", "is_default": any_of(bool)}])) == [], "Addresses of the customer"
  ```

  A structural check only when the plan has no known content yet (a brand-new account), saying so.
- Never a fake check (`assert response is not None`), never a `try/except` around a check.
- Assert known values (the test's own data, a documented constant, a bound) — never re-implement the
  product's calculation; no defensive branches for what a check covers. Prove "created" by the test's own
  entity (its id, its `AQA` name), "nothing created" by no create request leaving the page — never by a
  shared list compared before and after.
- What a route names is what the test checks — the action's answer by `answer_to(…, has=… | check=…)`, the
  screen by the token's kind — nothing more, nothing less; never a second read of what the answer held
  (`plans.md` §Routes). A stand-data rule says what the server could get wrong; one restating the answer
  ("the list has items") checks nothing. A `check=` rule returns what breaks it — a list, empty when it
  holds — and `answer_to` fails with that list; a spec calling such a rule itself expects the list empty:
  `assert totals_add_up(answer) == [], "totals"`.
- A check finds its element by the test's own data (its `AQA` name) or inside one block (the dialog, the
  cart panel) — never a text searched over the whole page: a leftover or another run's row would pass it.
- A 5xx from the real server is never a case's expected result: it is a bug, filed. Only a mocked UI case
  shows one (`data-and-fixtures.md` §Data sources).

<!-- pack:checks-in-the-step -->
## Checks in the step

A check is an `expect(…)` or an `assert` written in the test's own step — never inside a helper: a reader sees
every check, and a later change cannot weaken one the step does not show. Helpers read and find; the step judges:

| What is checked | The reader | The step |
|---|---|---|
| an HTTP answer (a client's call or the page's, `when_answered`) | `answer_of(…)` → `Answer(status, body, says, text)` (`text`: the body as it came, `""` only when empty; `says`: the endpoint, status, body; for a 401/403 session or rights) | `assert order.status == 201, order.says`, then checks of `order.body` |
| signed in / sent to sign-in | `signed_in(page, app)` / `sees_sign_in_form(page, app)` | `poll(lambda: signed_in(page, app), "…").to_be(True)` |
| a message after an action | `toast_with(page, "<exact text>")` | `expect(toast_with(page, text), 'Message "…"').to_be_visible()` |
| order, filters | `out_of_order(values, "asc")` / `items_not_matching(items, rule)` | `== "none"` / `== []` (§Sorting and filtering) |
| an app's rule | `rows_not_adding_up(figures)` in `src/assertions/<app>/` — a value or what breaks it | `assert rows_not_adding_up(table.figures()) == [], "Rows whose parts do not add up"` |

Two checks stay in the call, named on the step's own line: the action's answer handed to `answer_to(…, has=… |
check=… | sent=… | query=… | status=…)` and a stand-data precondition, `expect_stand_data(holds, StandNeed(…))`.
`qa:gate` fails an app's rule in `src/assertions/<app>/` that calls `expect`, `assert` or `poll` in a file not
committed yet (warns on older ones) and warns on an `expect_*` check helper (`expect_json`, `expect_toast`,
`expect_sorted`, …) in a spec being written. Playwright's `expect` takes a page,
a locator or an API response only: a plain value is checked with `assert actual == expected, "<name>"` (pytest
shows the difference); part of a value is checked with `mismatches(actual, expected) == []`
(`src/assertions/shared/matching.py`); `contains([...])` and `any_of(type)` build an expected value — alone they
check nothing. No soft checks: each fact its own `assert` or `expect`.

<!-- pack:locators -->
## Locators

`get_by_test_id` → `get_by_role` with its name → `get_by_label` → `get_by_placeholder` → `get_by_text` (stable,
inside a block) → CSS as a last resort; only in Page Objects and components, never raw selectors in specs
(`ui.md` §Locators).

<!-- pack:readable-code -->
## Readable code

A reviewer reads top to bottom without scrolling back: **every line acts, checks, or is needed to do one of
the two.** Deviate only when a case genuinely needs it, saying why in one comment. Guide sizes in statements
(a smell, not a quota): API test ~15–20, UI test ~25, a step ~8, a spec file ~250, a Page Object ~150.
- **Comments say why, briefly — never history**: one or two lines, only where code cannot say it (a product
  quirk, a workaround and its reason). No dates, "confirmed live", "used to", "fixed after" — history goes
  to the plan's change log and git; no comment restating the next line; a class or fixture docstring at most
  three lines. Findings (an odd locator, a missing test id, stand drift) go to the change log, not the code.
- **Names carry the meaning** (`disposable_address`, `start_capturing_create_requests()`, `rows_not_adding_up`) —
  no `data1`, `res2`, decoding abbreviations, never `helper`, `utils`, `data`, `manager`, `handle_flow`.
- **Nothing speculative or dead**: no method, type, option or helper "for later". An unused Page Object
  member fails the gate, an unused import or variable fails `npm run typecheck` (pyright), a module-level name
  imported nowhere is warned — delete it. Code taken out of the suite is deleted (`01-workflow.md` §Cleanup).
- **Plain code**: a call fitting ~120 characters stays on one line, a longer one breaks once per argument; one
  statement per line; constants that matter to the reader (`NONEXISTENT_ID`) named at the top. Assertion
  literals list the fields proving the case, not the whole response. In API tests and support code: name the
  intermediate value (`orders_without_items = [order for order in orders if not order.items]`, then the check);
  read the body, then pick from it — never `answer_of(…).body.items[0]`; plain comprehensions and loops, no
  nested comprehensions, `functools.reduce` or `next(…)` tricks; no tables of field-name strings (`row[count]`).
  Two or three variants: write the lines out; a table only for four or more, or one table driving several checks.
- Heavier code is justified for a table-driven `for` over variants of one rule, a Page Object method hiding a
  genuinely fiddly widget, or a short comment on a quirk a reader would otherwise "fix". In review each smell
  alone is *Minor*, *Major* when they make the spec unreadable.

<!-- pack:sorting-and-filtering -->
## Sorting and filtering

A fixed count or order on data the test does not control proves nothing. Prove the behaviour with the
template's `src/assertions/shared/sort_filter.py` — never a comparison loop in a spec, the check in the step:
- `out_of_order(values, "asc" | "desc", strict=…, label=…)` returns the first pair out of order and its
  position, or `"none"` (equal neighbours allowed unless `strict`): `assert len(prices) > 1, …`, then
  `assert out_of_order(prices, "asc") == "none", "Prices: first pair out of order"`.
  `items_not_matching(items, ItemCheck(label=…, name=…, matches=…))` returns the names breaking the rule:
  `assert len(items) > 0, …`, then `== []`. Both log what they inspected through `safe_logger` — never a
  console summary of your own.
- Values are normalized first (prices and percentages as numbers, dates as timestamps, names lower-cased); in
  UI tests the reader returns text as shown and the app's display helper converts it
  (`src/assertions/<app>/display.py`, `prices_of(shown)`) — never a comprehension or `float(…)` in the spec. A
  filter's predicate is wrapped once as a named rule in `src/assertions/<app>/` (`in_stock_only = ItemCheck(…)`),
  never a check, which the step hands to `items_not_matching`.
- Filtering: every visible item matches; a positive case has at least one result; a negative case asserts
  the empty state. Reset: controls and state back at baseline, not the exact original order. Paginated or
  virtualized lists: the loaded page only, unless the case is cross-page — never "the whole dataset is
  sorted" from one page. Exact counts or order only on controlled data (API-seeded, mocked) or when the count
  is under test. Sorting needs two distinct values on the stand, a positive filter a matching item —
  otherwise the precondition fails with `expect_stand_data`.

<!-- pack:the-allure-report -->
## The Allure report

- The kit's pytest plugin (`src/reporting/plugin.py`, with `report_tree.py`) fills every test — also one that
  failed before its body ran — from its path, tags and annotations: the tree `<App> › <Area> › <Feature> › API |
  UI › test`, `<App> › User journeys (E2E) › <Area> › test`, `<App> › Smoke · is the stand alive › Sign-in` (in a
  smoke run the features' smoke tests appear under Smoke too); `layer` from the folder; the app as a `platform`
  label and tag (several apps → a report per app beside the all-apps one); `severity` from the plan scenario whose
  heading is the test's title (Major → Allure normal; none → `@smoke` critical, `@regression` normal).
  allure-pytest records the title and tags; failure screenshots, traces and videos attach to the failed test;
  tooling labels are dropped (`allure_post.py`).
- **Specs, Page Objects, clients and data never call Allure** (`import allure`, `allure.*`) — only
  `src/reporting/` does. Links come from annotations (`tms(<id>)`, a known bug's ticket from
  `specs/known-bugs.md`); extra text is `attach(name, text)` of `src/reporting/notes.py` (masked by it);
  `with step("…"):` is the step structure, never Allure steps.
- Every npm test script clears the last results first (`npm run test:app -- <app> [layer] [targets]`); `npm run allure:open`
  generates and serves, `npm run allure:report` only writes `reports/allure/html`. A feature's API and UI in
  one report → one command (`npm run test:app -- <app> tests/api/<…> tests/ui/<…>`). Never pass `--alluredir` or
  `-p no:…` on the command line — pyproject.toml's `addopts` sets the results folder, and a changed one makes the
  Allure results silently stop. History: `reports/allure/history.jsonl` (git-ignored), trends need two generates.
  The report shows real stand data: publish it with restricted access.

<!-- pack:nothing-focused -->
- Nothing focused or skipped in a spec, locally too: no `pytest.mark.only` / `focus` and no `pytest.skip(…)`
  inside a step (`qa:gate` fails them); run one test with `--grep` or its `<spec>:<line>`. A test switched off for
  a missing setup is `skip_if(condition, "<why>")`.

<!-- pack:spec-owns-example -->
```python
# bad — the steps, actions and checks are hidden in a local function
def run_search_scenario(catalog_page, query): …
# good — the scenario stays in the test
with step("Search for shoes"):
    catalog_page.search("shoes")
with step("Verify every result matches"):
    assert items_not_matching(catalog_page.results.items(), named_shoes) == [], "Results not named shoes"
```

<!-- pack:homes-table -->
| Responsibility | Lives in |
|---|---|
| reusable checks, invariants, `shown_<block>` expectations, display helpers, stand-data rules handed to `answer_to(…, check=…)` | `src/assertions/<app\|shared>/` |
| locators, actions, readers | `src/pages/<app>/<x>_page.py`, `src/components/<app>/<x>_component.py` |
| what a page sends or receives, when a test checks it | the spec: the action's answer via `answer_to` / `answers_to`, sent requests via `capture_requests`; other request patterns in `src/setup/<app>/` |
| preparing the browser before a page opens; stand lookups, multi-step preparation without teardown | `src/setup/<app>/` |
| payloads, form values, datasets, unique values | `src/data/builders\|datasets\|generators/<app>/` |
| an API area's requests, their answer models (`json(…, Model)`) and the answer paths the page sends (`answer_path("POST", …, Model)`); the app's models from `npm run api:types` (`contract.py`) | `src/api/clients/<app>/<x>_client.py` |
| what two or more tests stand on, disposable records, bound clients, a rule's oracle | `src/fixtures/<app>/data.py`; made through the page (a `UI setup`) → `pages.py` |
| logging (the only allowed console output) / redaction beyond `mask_secrets` | `src/logging/safe_logger.py` / `src/security/` |

`<app>` under `src/` is the app's snake_case name (`order_desk`); the folders under `tests/` keep its kebab slug.

<!-- pack:repeats-table -->
| The repeated piece | Its home | Example |
|---|---|---|
| a lookup or constant over one resource (an id by name) | that resource's client file | `search_options(criteria).category("Books")` |
| a default request body | the builder, called inside the client | `product_search.search(category_ids=[id])` |
| the answer's model (`json(…, Model)`; an app with `contract.py` takes its models from there) | the client | `json(self.api.get(f"orders/{id}", headers=self.headers), Order)`, no model named in specs |
| reading, acting on or addressing a page (its URL and query format) | the Page Object | `product_search_page.open(category_ids=[id])` |
| how a block shows data, a rule its figures follow — even in one test | `src/assertions/<app>/` | `shown_delivery(order)`, `rows_not_adding_up(figures)` |
| a check used by 2+ specs | `src/assertions/<shared\|app>/` | `items_not_matching(…)` |

<!-- pack:a-spec -->
a `*_test.py`

<!-- pack:named-check-example -->
`expect(x, "Add address button")`

<!-- pack:stand-data-helpers -->
`stand_data_missing` / `expect_stand_data`

<!-- pack:readable-error-file -->
`src/reporting/readable_error.py`

<!-- pack:failure-cause-file -->
`src/reporting/failure_cause.py`

<!-- pack:test-code-error -->
a TypeError, AttributeError or KeyError

<!-- pack:safe-logger -->
`safe_logger`

<!-- pack:retries -->
the kit's plugin retries only the stand's errors (`causes.json` `retryOn`: no answer, 502–504, a dropped connection, a crashed browser; pytest-rerunfailures `only_rerun`) — once locally, twice on CI, the E2E project once, smoke never; any other failure is red at once

<!-- pack:fixed-wait -->
`wait_for_timeout` / `time.sleep`

<!-- pack:one-way-example -->
`next(o for o in options if o.name == name)` next to `search_options(…)`
