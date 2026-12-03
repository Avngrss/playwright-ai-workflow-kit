<!-- The Python pack's part of agents/rules/specs.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
Writing a spec — the spec:draft skeleton, imports, titles of cases and scenarios, steps, fixtures instead of hooks, tags per test (a tag says only when a test runs; no layer tag, no severity), a UI test reads as its case, the action's answer (answer_to), named checks, one step proves one thing, isolation and locks, signing in (auth as, role, session), multi-role and E2E specs, smoke, @visual / @cross-browser / @responsive

<!-- pack:the-shape-of-a-test -->
## The shape of a test

A test reads like the manual case it automates: the title is the outcome, the steps are what a person does,
the checks are what they see — nothing else.

```python
from src.assertions.shared.http import answer_of
from src.data.builders.shop.address_builder import address_builder
from src.fixtures.shop.test import describe, step, test


@describe("Account — Addresses (API)")
class TestAddresses:
    @test("Adds a delivery address", tag=["@regression"])
    def test_adds_a_delivery_address(self, addresses, cleanup):
        payload = address_builder.build()

        with step("Add the address"):
            created = answer_of(addresses.create(payload))
            assert created.status == 201, created.says
            cleanup.undo(addresses.create_undo(created.body.id))

        with step("Verify it reads back as saved"):
            saved = answer_of(addresses.get(created.body.id))
            assert saved.status == 200, saved.says
            assert (saved.body.city, saved.body.is_default) == (payload.city, False), "Delivery address"
```

- **Each test starts as `npm run spec:draft -- <plan> <#>`** — the plan block's title, tags, case link, role
  and one `with step("…"):` per plan step, each holding its route and expectation as comments, in the owner's
  spec; the code replaces the comments. `qa:gate` fails a test still holding `# Route…:` / `# expect:` comments,
  a bare `pass` step or a `<…>` in its title or a step's.
- `test`, `step`, `expect`, `describe`, `use` and `case_links` come from `src.fixtures.<app>.test` — the app of
  the spec's folder (snake_case), never `playwright.sync_api`, `src.fixtures.test` or another layer of the chain.
  Fixtures are the test's parameters; the app's reach it through `tests/<layer>/<app>/conftest.py`.
- One `@describe` class per feature in a file — same-titled describes group as one suite in the report.

<!-- pack:steps -->
## Steps

- Every UI and E2E test uses `with step("…"):`; API tests do when there is more than one phase.
- 2–5 steps (3–6 for a journey), imperative and capitalised, in a manual tester's order; each routed step of
  the plan in a step of its own (the gate counts a screen check per routed step). The check step starts with
  **Verify** (a one-step case: "<Action> and verify <what>"), setup with **Setup:**, cleanup with **Cleanup:**.
- No implementation words in step names — API, request, response, fixture, locator, payload, id. "Open the
  browser" and "log in" are fixtures, not steps. Never wrap every action in a step, never the whole body in
  one generic step.

<!-- pack:a-ui-test-reads-as -->
## A UI test reads as its case

A UI test is the plan's case in code: its steps are the plan's steps, each holding that step's action and
checks. The step titles and check names alone tell the case — a reader never opens another file to follow it.

```python
with step("Open the delivery details and verify them"):
    order_page.delivery.open()
    assert order_page.delivery.read() == shown_delivery(placed_order), "Delivery details"
```

- **What the server answered the action** (an `intercept` route) → one line with the action in it, the answer
  checked inside the call; then the screen:

  ```python
  invitation = answer_to(invite_to(team), lambda: members_page.invite(email), has=invited)
  assert members_page.invitation(email) == shown_invitation(invited, invitation), "Pending invitation"
  ```

  `has=` the case's own values (a list: a list, or `contains([…])`) · `check=` a named rule of
  `src/assertions/<app>/` for stand data (`check=paid_as_in_billing(billing)`) · `sent=` / `query=` what the page
  must send · `status=` when not 200 · `answers_to([a, b], lambda: …, [{…}, {…}])` for several answers. The
  screen is expected from the case's data — the answer joins only for what the server alone knows,
  `shown_<block>(answer)` only for stand data; a value the case states (an empty account's zeros) is
  `shown_<block>()`. The spec never parses an answer, reads it again or names a path (the client's `answer_path`).
  A `no-request` / `screen-only` step listens to nothing; a client call in a check step only as the route's one
  `read` — a `Setup:` read whose result a check uses is a check (the gate fails both).
- **A block that changes in place** after the action (no spinner, no sign of new data) is read until it
  matches, never once: `poll(lambda: members_page.read(), "Members").to_equal(shown_members(…))`.
- **What the screen shows** → a reader of the Page Object, one per block a test checks, returning the block
  as shown (`{"Address": "…", "Window": "10:00–12:00", "Courier": "…"}`). An action of the case is one method.
- **What is expected** → `shown_<block>(data)` in `src/assertions/<app>/`: a plain dict literal of the block
  as the screen shows it, built with the app's display helpers (`shown_date`, `shown_money` in `display.py`,
  matched to what the page shows live — never a locale's own formatting). They format through
  `date_as_shown` / `number_as_shown` (`src/assertions/shared/display.py`): the app's time zone and language, as
  its browser runs (the map's ```app-wide `timezone:` / `locale:`) — never `strftime` or `locale`, which follow
  the machine. One function per block, never per-field helpers glued in the test.
- **Never in a UI or E2E spec**: a function with parameters (`lambda row: …`, a nested `def`); a comprehension,
  `map`, `filter`, `sorted`, `sum`, `set(…)`, a slice; a conversion (`round`, `.upper()`, `.strip()`, `.split()`,
  a format spec); `x or default` or `cast(…)` on data; a value picked from a call (`page.read()[0]`,
  `page.read().total`) — `qa:gate` (`reading.mjs`) fails them in specs being written.
- **These stay**: a short f-string (`f"{count} items"`), a table of values driving a `for`, an action handed to
  a helper (`lambda: page.reload()`), a mock's route handler (`lambda route: …`).

<!-- pack:every-check-names-what-it -->
## Every check names what it checks

`expect(x, "<what a person calls it on screen>")` on every locator or page check, `assert actual == expected,
"<name>"` on every value — the report leads with the name (`Add address button / Expected: … / Received: …`).
Noun phrases, never personal data. An answer's check takes `answer.says` as its message — it names the endpoint
(`code.md` §Checks in the step).

<!-- pack:hooks -->
## Hooks — fixtures

- pytest has no hooks in a spec: what TypeScript's `beforeEach` does is an autouse fixture of the test's class,
  and it only opens the page and waits for its loaded marker. Tests opening a page the same way share a
  `@describe` class with that fixture — an opening copied into two tests fails the gate — unless a test takes
  that opening's answer (`answer_to(…, lambda: reports_page.open(shop))`): then the opening is its action and stays
  in it. A test of navigation itself never sits under a fixture that already went to the destination.
- No UI login in an autouse fixture unless login is the feature; sessions come from `@use(role=…)`.
- A class- or module-scoped fixture with a side effect (`beforeAll`'s place) needs `@describe(…, mode="serial")`;
  any other setup or cleanup: the mechanism ladder in `data-and-fixtures.md`.

<!-- pack:signing-in-auth-as-role -->
## Signing in — auth as, role, session

- The plan's `auth as:` — `action`: login is under test, visible in the spec; `precondition`: a session is
  needed, the template's universal login gives it; `none`: signed out. Never a `logged_in_page` / `admin_page`
  fixture hiding the role.
- A role: `@use(role="member")` on the test or its class; `role="none"` = signed out. `page`, `context`, every
  Page Object and `auth_headers` follow it. Never a Page Object per role, `…_as_manager` fixtures or
  `browser.new_context(storage_state=…)` in a UI spec. A role not set up fails loudly; a test never runs
  signed out by accident. API specs never sign in through a browser — headers come only from `auth_headers`.

| `@use(session=…)` | The browser | For |
|---|---|---|
| `"shared"` (default) | the run's shared session | everything else |
| `"own"` | a fresh sign-in of its own, never shared | a test that signs out, changes the password, ends sessions |
| `"signed-out"` | no session — the test calls `sign_in()` (or `sign_in("<role>")`) | a sign-in or sign-out case |

The gate fails a spec that signs out, changes the password or ends sessions without `"own"` or
`"signed-out"`. With the app's first sign-out test, check once whether signing out ends every session of the
account: run it, then `npm run test:app -- <app> smoke --no-deps -g "data requests"`. Refused → sign-out
tests get their own account (`roles: user, sign-out-user` + `session="own"`); record the answer as a comment
in the app's ```auth block.

<!-- pack:e2e-specs-and-several-roles -->
## E2E specs and several roles

- 3–6 steps in a manual tester's order; the journey stays visible in the spec — never a `run_whole_flow()`, a
  fixture or Page Object method doing it. Tag `@regression`.
- API and fixtures only create preconditions and clean up (`Setup:` / `Cleanup:` steps, or the route's one
  `read`) — never instead of a UI step, no full contract checks, no mocked responses; the action's answer
  through `answer_to` as in a UI test. Reuse the area's Page Objects; explore live any screen they do not cover.
- Final check: the user-visible outcome, never "the URL changed" alone. Data: disposable and removed; never a
  shared account's mutable state without its lock.
- Several roles: the test's own `page` for its role, and one page per further role from the `page_as` fixture
  (signed in, with the app's time zone, language and overlays, closed after the test), roles only from the map;
  which role acts at which step comes only from the journey brief, and a role missing from the map or `.env`
  blocks the whole journey:

```python
@use(role="customer")
@test("A customer places an order, a manager approves it", tag=["@regression"])
def test_order_approved(self, page, page_as):
    manager = page_as("manager")
    with step("The customer places the order"):
        ...  # the customer's Page Objects on page
    with step("The manager approves it"):
        ...  # the manager's Page Objects on manager
    with step("Verify the customer sees the approved status"):
        ...  # the customer's again
```

An action's answer on another role's page: `answer_to_on(<that page>)(…)` — `answer_to` hears only the test's own page.

<!-- pack:case-link -->
- A case link: `tms = case_links(<folder>)` once per spec, at module level, from the app's `test.py` (the folder
  only when the case link has `{folder}`), then `annotation=tms(101)` — one `tms(…)` per merged case
  (`[tms(101), tms(102)]`); the URL is built from the map, never spelled in a spec.

<!-- pack:switched-off -->
- `skip_if(condition, "<why>")` only; never `pytest.skip()` / `@pytest.mark.skip` without a reason.

<!-- pack:module-state -->
- A module's top level lives as long as its worker process: a list, dict or set there that any code changes, or
  a `global`, is shared by every test the worker runs — in specs and in `src/` alike. The value goes into the
  test, a fixture, or `once_per_worker` for a stand lookup; only a read-only memo of a file or the map stays,
  marked on its line `# memo: <what>`. `qa:gate` fails the rest:

  ```python
  placed_orders = []  # bad — the next test of the worker reads the last one's order
  with step("Setup: place an order"):
      placed_order_id = place_order(orders)  # good — the test's own
  ```

<!-- pack:describe-configure -->
- No `mode="default"` on a `@describe` (the whole file in one worker) — the gate fails it; `mode="serial"` only
  together with a class- or module-scoped fixture, and that only for a one-time read-only bootstrap.

<!-- pack:locks-example -->
  ```python
  @test("Collapsing the filter panel is remembered", tag=["@regression"], lock="order-filter-panel")
  def test_filter_panel_remembered(self, orders_page): …

  @describe("Order board settings (UI)", lock="board-settings")
  class TestBoardSettings: …
  ```

<!-- pack:shared-items -->
- A lookup finds items by their data, so it may return an item another feature's tests change: every
  `once_per_worker` result is checked against the Stand item column, and a test reading a listed item without
  its lock fails at once, saying what to do (`src/setup/shared_state.py`); a finder not going through
  `once_per_worker` calls `check_shared_items(lookup, found)`. The plan's `Data:` line says the choice: leave the
  item out of the lookup, take its lock, or ask for another item on the stand.

<!-- pack:masks -->
- Masks are required when a filled form or profile, a generated email, phone, name, id, order number or
  timestamp, a password or token field, or a field the UI brief names is visible; omitted only for an empty
  default state (the plan says so). `mask=` sits in the spec's `expect_screenshot(…)`, taking the Page Object's
  `visual_mask_targets` locators (plan-backed fields only); a helper reusing masks lives in
  `src/assertions/<app>/` (`screenshot_masks.py`), never with guessed default selectors. Cannot be
  stabilized safely → postpone the checkpoint and say why.

<!-- pack:step-call -->
`with step("…"):`

<!-- pack:error-code-check -->
`assert body["error"]["code"] == "BadArgument", "Error"`

<!-- pack:tags-example -->
`@test("…", tag=["@regression"], annotation=tms(101))`

<!-- pack:older-severity -->

<!-- pack:lock-option -->
`lock="<name>"`

<!-- pack:expected-failure -->
`pytest.mark.xfail`

<!-- pack:screenshot-call -->
`expect_screenshot(target, "<name>.png")`

<!-- pack:visual-spec-file -->
`<feature>_visual_ui_test.py`

<!-- pack:fixed-wait -->
`wait_for_timeout` / `time.sleep`
