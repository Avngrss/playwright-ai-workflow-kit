<!-- The Python pack's part of agents/rules/data-and-fixtures.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
Fixtures and test data — the shared chain and an app's own fixtures, never hiding the action, the setup/cleanup ladder, recommending a fixture, disposable data, cleanup.undo and the undo journal, sweeps, builders, generators, datasets, each case's data source, each value a case names (a rule or an illustration), the AQA marker, stand lookups and stand:find, a kept item's facts, a baseline period's signed-off figures, facts only another system knows, and the sign-in setup (the map's ```auth block, API modes, sessions, several apps)

<!-- pack:the-chain-and-an-app -->
## The chain and an app's fixtures

- The shared chain `base → reporting → api → auth → data → pages`, registered in that order by the root
  `conftest.py` (`pytest_plugins`), with `src/fixtures/test.py` giving the grammar (`test`, `describe`, `use`,
  `step`, `expect`), is the template's, changed only on request (`02-guardrails.md` §Shared code). It holds
  mechanism only — `page`, `api_request_context`, `storage_state`, `auth_headers`, `cleanup`, `sign_in`,
  `page_as`, `role`, `session`, `platform` — all following the test's app, and knows no product.
- A project's fixtures go to **its app's files**, from the first app on: data, bound clients of the
  signed-in role, disposable records → `src/fixtures/<app>/data.py` (it takes `auth_headers`,
  `api_request_context` and `cleanup` as parameters); Page Objects → `pages.py`; `test.py` re-exports the
  grammar, and specs import from it (`from src.fixtures.shop.test import test, step, expect`). pytest sees a
  fixture only where it is registered: `tests/<api|ui|e2e>/<app>/conftest.py` takes the app's `data.py` and
  `pages.py` fixtures, so only that app's tests see them. `npm run app:add -- <app>` creates all of them.
- An app fixture never reuses a shared or pytest-playwright name (`page`, `context`, `cleanup`,
  `auth_headers`, `storage_state`, `api_request_context`, `platform`, `role`, `base_url`, …) — it would silently
  replace it for that app's tests (`qa:gate` fails it).
- Components are reached through their page, never fixtures by default; a builder is a fixture only when
  several specs reuse it; another role's client is another fixture only when a test needs it.

<!-- pack:adding-a-fixture -->
## Adding a fixture

A fixture the user asked for → add it. One `qa:gate` asks for — the same `Setup:` step in several tests of the
confirmed run (`repeats.mjs`) — → add it in the app's file for its kind (`data.py` or `pages.py`, `@pytest.fixture`,
`yield` for what it gives when it has teardown) and name it in the summary: the confirm's yes covers it. Any
other you infer from repeated setup → recommend it first:

```text
Fixture recommendation:
- candidate: <name>
- layer: data | pages
- evidence: <where the repetition is>
- if skipped now: <what the spec does instead>
```

A fixture used by exactly one test is not reuse yet — except a disposable-data fixture and a stand-data rule's
oracle (`plans.md` §Routes), which one test may own. Before adding one, answer all: what object does it
provide? Is it thin (setup, wiring, teardown)? Does the action under test stay visible? Is it in the app's
file for its kind, and does its tests' conftest take it? Would a second spec use it? Any unclear answer → no
fixture; call it in the spec.

<!-- pack:disposable-data-and-what-tests -->
## Disposable data and what tests stand on

```python
@pytest.fixture
def disposable_address(addresses: AddressesClient, cleanup: Cleanup) -> Address:
    created = answer_of(addresses.create(address_builder()))
    assert created.status == 201, created.says
    cleanup.undo(addresses.create_undo(created.body.id))  # on disk before the test runs; sent even if it failed
    return created.body
```

- Teardown stays thin and idempotent. Every `disposable_…` fixture registers its undo with `cleanup.undo` or has a
  `src/data/sweeps.py` entry naming it in a comment (the gate fails one with neither); every entry says
  `platform="<app>"`.
- What two or more tests stand on (an item found on the stand, an object prepared for them) is an app fixture
  named after what it is — in `data.py`, or in `pages.py` when it is made through the page (a `UI setup`:
  `data.py` never imports Page Objects); the lookup stays a function in `src/setup/<app>/` (a `UI setup`: the
  Page Object's method), called in a step that shows in the report:

  ```python
  @pytest.fixture
  def reported_project(projects: ProjectsClient, reports: ReportsClient) -> Project:
      with step("Setup: a project with reports in the last 30 days"):
          return project_with_reports(projects, reports, last_30_days())
  ```

- **The order** (pytest): autouse fixtures — a test class's page-opening fixture — are set up before the
  fixtures a test only lists. So a `UI setup` fixture acts on the page the class's autouse fixture opened — it
  never opens the page again, and it is never autouse itself (it would run before the page is open).
- An app's setup file holds one subject (the stand items its tests need, one prepared object's upkeep).
- **A test reads every fixture it lists** — a parameter is read in the body, never a silent precondition. A
  precondition the test does not read goes into what it reads: the fixture it takes depends on it
  (`def shared_board_page(shared_board: Board, board_page: BoardPage) -> BoardPage: return board_page`), or a
  guard over the data it then checks (`expect_stand_data(len(found) > 0, StandNeed(…))`).

<!-- pack:where-data-lives -->
## Where data lives

```text
src/data/builders/<app>/*_builder.py               valid structured payloads or form values, one per layer
src/data/generators/<app|shared>/*_generator.py    unique primitives: name, email, id, date
src/data/datasets/<app|shared>/*_dataset.py        constants, invalid and boundary values
src/data/datasets/<app>/<feature>_baseline.py      a baseline period's signed-off figures (§A baseline period)
src/data/sweeps.py                                 the marker sweep: what no undo journal knows
src/data/baseline.py                               baseline() — what a baseline period is written with
```

- Created on a feature's first real need, never speculatively. `shared/` holds what no app owns (a unique
  name, a date, a 256-character string); one written for an app that a second app needs moves there, never
  copied. A builder is always its app's.
- Before writing a shape, search the app's folders, `shared/` and `src/setup/`. The same shape in two places
  (a full payload, a default profile, an invalid value, a `create_valid_…` helper) moves to the data layer.
  Fine inline: small deterministic scenario constants, a one-off invalid override, table-driven scenario
  metadata (field names, expected error text).
- **Builder**: reusable structured domain data, valid by default, invalid only through explicit keyword
  overrides (`address_builder(city="Berlin")`); no UI actions, requests or checks; never for one-off payloads,
  constants or test mechanics. An entity shaped differently per layer (an API payload vs form values) gets one
  builder per layer, sharing only neutral constants via a dataset. Setup helpers and clients consume the
  builder; none keeps a parallel default payload.
- **Generator**: unique or formatted primitives only — never a domain object, `os.environ` or a check. It
  puts the **`AQA` marker** at the start of every name or text a test creates.
- No random or time-based values inline in specs or Page Objects (`datetime.now()`, `time.time()`, `random`,
  `uuid4()`) — a generator. A library of realistic fake data only for a confirmed need. A generated email is
  always `aqa-<random>@example.test`; never data that could reach a real person, phone or payment system.
- **No real person's details** in a dataset, builder or spec: no real name, email or account id.
- **The signed-in account's ids come from a fixture** at run time (`customer_id`) — never written in a spec,
  title, annotation, log or message, and never a check's expected value (a failure would print them).

```python
address = address_builder(city="Berlin")                                            # good
address = {"street": "Main 1", "name": f"John {time.time()}", "city": "Berlin"}     # bad
```

<!-- pack:hidden-action-example -->
```python
# bad — the test is about signing in, and signing in is now invisible
@pytest.fixture
def logged_in_page(page: Page) -> HomePage:
    LoginPage(page).sign_in(user)
    return HomePage(page)

# good — the action stays in the test
@test("A customer signs in with a valid password", tag="@regression")
def test_signs_in(self, login_page: LoginPage, customer: Account) -> None:
    with step("Sign in with a valid password"):
        login_page.sign_in(customer)
    …
```

A name needing a past-tense verb (`sorted_catalog_page`, `created_order`) is the tell. Name a fixture for what
it **provides**: `catalog_page`, `orders`, `disposable_address`.

<!-- pack:lowest-mechanism -->
1. disposable or unique data — no cleanup needed
2. `@use(role=…)` / `@use(session=…)` — auth as precondition (`specs.md` §Signing in)
3. fixture teardown (after `yield`) — a reusable create + delete pair, runs even on failure
4. a `src/setup/<app>/` helper called from a fixture or the spec
5. an autouse fixture of the test class — shared read-only context only: open the page and wait for its
   loaded marker
6. `cleanup.undo(<client>.…_undo(…))` right after a create or change, in the spec
7. `cleanup.add(lambda: …)` — rare, idempotent cleanup of what lives in this run that fixture teardown cannot own
8. a class- or module-scoped fixture with a side effect — almost never; only in `@describe(…, mode="serial")`,
   one-time read-only bootstrap
9. the session sweep (`pytest_sessionstart` / `pytest_sessionfinish` of the kit's plugin) — infrastructure only
   (the template's)

<!-- pack:mocked-route -->
- `mocked`: UI specs only, only the response the screen renders — never in API or E2E, never a success answer
  of the action under test (a mocked "saved" proves nothing; its failure — a 500, then the error and Retry — is
  a case of its own), never inside a Page Object, component or client. `page.route` sits in the spec under
  `# mocked: <why the real state is unreachable>`; it matches the real request path as seen live, as a
  compiled regex (`re.compile(r"/api/orders(\?|$)")` — a glob's `*` stops at `/`), and the test proves the route
  was hit (the handler counts its calls, checked after the action).
- **A mocked failure looks like the real one**: a server error is a 500 (or the status the case names), never
  a 503 (the client may retry it); a lost connection is `route.abort()`, never `context.set_offline` or
  throttling (the page may queue the save). The one exception: a case about the page's own offline state (one
  page-level message instead of an error per section) — `context.set_offline(True)`, only after the page's code is
  loaded (a page never opened hangs offline); still never offline to fail a save. A "saving…" state holds the real
  request until its check is done, then releases it; a request still held when the test ends is aborted, never
  released.

<!-- pack:undo-steps -->
1. The test puts back what it creates or changes: `cleanup.undo(orders.create_undo(id))`,
   `cleanup.undo(profiles.update_undo(id, before))` right after the change. The client builds that request as
   data (`UndoRequest`: method, path, label, data — no request sent); `cleanup.undo` writes it to
   `state/undo-journal/` (secrets kept by their `.env` name) before the test goes on, and sends it after the
   test as its role (or `as_role=`), newest first, also on failure. `cleanup.add(lambda: …)` only for what lives
   in this run (a tab, a route) — the gate warns on one that changes the stand. No `try: … finally: …` for
   data.

<!-- pack:sweep-step -->
4. The sweep catches the rest, before and after every pytest run (`npm run data:sweep` alone), for that
   run's apps only: first the undos the journal still holds — any app, nested entities and settings alike,
   newest first, nothing to configure — then the optional `SWEEPS` entries of `src/data/sweeps.py` (`list_path`,
   `is_leftover` by the marker, `delete_path`, `platform`) for data no journal knows. Kept: an undo younger than
   30 minutes or of a process still running, and an entity whose entry's `created_at` (a field, or
   `time_in_marker(name)`) is that young — another run may be using it. An undo the stand keeps refusing is
   given up after 3 sweeps or once a day old, said once in the sweep log; a PUT/PATCH over a day old is
   given up unsent (it would undo later changes). The CI templates do not keep `state/`
   between jobs: a CI job cut short falls back to the marker sweep.

<!-- pack:stand-data-bullets -->
- **A kept item's facts** — what the plan records of an item only the tests use and change (its name, the
  children its setup gave it) is case data: a dataset constant, expected with `has=`, proven still there by
  `expect_stand_data` before the action. What people or the app change (a count, a status), and every fact of a
  real stand item, is read live.
- When it does not: the lookup raises `stand_data_missing(StandNeed(item=…, problem=…, needed=…, check_by_hand=…))`,
  a precondition calls `expect_stand_data(holds, StandNeed(…))` (`src/assertions/shared/stand_data.py`) — never a
  plain `raise` or `assert`; the report then sorts it under "stand data", not a bug.
- "Any fitting item will do" → search once per worker: `once_per_worker(key, find)` (`src/setup/once.py`),
  never a whole-stand scan in every test.

<!-- pack:keep-baseline -->
3. **Keep** them in `src/data/datasets/<app>/<feature>_baseline.py` through `baseline(scope=…, period={"from": …,
   "to": …}, signed_off={"on": …, "by": …, "how": …}, values=…)` of `src/data/baseline.py` (`by` a role, never a
   name; `how` what they were checked against). `qa:gate` fails one without its full sign-off or with a period
   not yet closed. The test asks the app for that period and expects `has=<its values>`.

<!-- pack:own-login -->
- **A project's own login** (neither a form nor a token endpoint — a signed request, a client certificate, a
  custom handshake): `src/setup/auth/project.py` provides `browser_session(browser, role, platform)` and
  `api_headers(browser, role, platform)` with roles and names from the block — no business flows, no credential
  in it; the user reviews it. A `storage_state` keeps cookies and `localStorage`, not `sessionStorage` — that
  needs `add_init_script` before `goto`.

<!-- pack:undo-update -->
`cleanup.undo(<client>.update_undo(id, before))`

<!-- pack:expect-stand-data -->
`expect_stand_data`

<!-- pack:auth-code -->
`src/setup/auth/`, `src/fixtures/auth.py`
