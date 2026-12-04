<!-- The TypeScript pack's part of agents/rules/data-and-fixtures.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
Fixtures and test data — the shared chain and an app's own fixtures, never hiding the action, the setup/cleanup ladder, recommending a fixture, disposable data, cleanup.undo and the undo journal, sweeps, builders, generators, datasets, each case's data source, each value a case names (a rule or an illustration), the AQA marker, stand lookups and stand:find, a kept item's facts, a baseline period's signed-off figures, facts only another system knows, and the sign-in setup (the map's ```auth block, API modes, sessions, several apps)

<!-- pack:the-chain-and-an-app -->
## The chain and an app's fixtures

- The shared chain `base → reporting → api → auth → data → pages → test.ts` is the template's, changed
  only on request (`02-guardrails.md` §Shared code); each layer imports the one before it. It holds mechanism only — `page`, `apiRequestContext`,
  `storageState`, `authHeaders`, `cleanup`, `signIn`, `role`, `session`, `platform` — all following the
  test's app, and knows no product.
- A project's fixtures go to **its app's files**, from the first app on: data, bound clients of the
  signed-in role, disposable records → `src/fixtures/<app>/data.fixture.ts` (built on `../test`; it has
  `authHeaders` and `cleanup`); Page Objects → `pages.fixture.ts` (on `./data.fixture`); `test.ts`
  re-exports them, and specs import `test` from it. `npm run app:add -- <app>` creates the three.
- An app fixture never reuses a shared or Playwright name (`page`, `cleanup`, `authHeaders`, `storageState`,
  `apiRequestContext`, `platform`, `role`, …) — it would silently replace it for that app's tests.
- Components are reached through their page, never fixtures by default; a builder is a fixture only when
  several specs reuse it; another role's client is another fixture only when a test needs it.

<!-- pack:adding-a-fixture -->
## Adding a fixture

A fixture the user asked for → add it. One `qa:gate` asks for — the same `Setup:` step in several tests of the
confirmed run (`repeats.mjs`) — → add it in the app's file for its kind and name it in the summary: the confirm's
yes covers it. Any other you infer from repeated setup → recommend it first:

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
file for its kind? Would a second spec use it? Any unclear answer → no fixture; call it in the spec.

<!-- pack:disposable-data-and-what-tests -->
## Disposable data and what tests stand on

```ts
disposableAddress: async ({ addresses }, use) => {
  const created = await answerOf(addresses.create(addressBuilder.build()));
  expect(created.status, created.says).toBe(201);
  cleanup.undo(addresses.createUndo(created.body.id)); // on disk before the test runs; sent even if it failed
  await use(created.body);
},
```

- Teardown stays thin and idempotent. Every `disposable…` fixture registers its undo with `cleanup.undo` or has a
  `src/data/sweeps.ts` entry naming it in a comment (the gate fails one with neither); every entry says
  `platform: "<app>"`.
- What two or more tests stand on (an item found on the stand, an object prepared for them) is an app fixture
  named after what it is — in `data.fixture.ts`, or in `pages.fixture.ts` when it is made through the page (a
  `UI setup`: the data fixtures cannot see Page Objects); the lookup stays a function in `src/setup/<app>/`
  (a `UI setup`: the Page Object's method), called in a boxed step that still shows in the report:

  ```ts
  reportedProject: async ({ projects, reports }, use) => {
    await use(await base.step("Setup: a project with reports in the last 30 days", () => projectWithReports(projects, reports, last30Days()), { box: true }));
  },
  ```

- **The order** (Playwright): auto fixtures and the fixtures a `beforeEach` hook takes are set up before the hook;
  a fixture only the test takes, after it. So a `UI setup` fixture acts on the page the `beforeEach` opened —
  it never opens the page again, and no hook takes it (it would run before the page is open).
- An app's setup file holds one subject (the stand items its tests need, one prepared object's upkeep).
- **A test reads every fixture it lists** (`tsc` fails an unread one). A precondition the test does not read
  goes into what it reads: the fixture it takes depends on it (`sharedBoardPage: async ({ sharedBoard,
  boardPage }, use) => use(boardPage)`), or a guard over the data it then checks
  (`expectStandData(found.length > 0, { … })`).

<!-- pack:where-data-lives -->
## Where data lives

```text
src/data/builders/<app>/*.builder.ts              valid structured payloads or form values, one per layer
src/data/generators/<app|shared>/*.generator.ts   unique primitives: name, email, id, date
src/data/datasets/<app|shared>/*.dataset.ts       constants, invalid and boundary values
src/data/datasets/<app>/<feature>.baseline.ts     a baseline period's signed-off figures (§A baseline period)
src/data/sweeps.ts                                the marker sweep: what no undo journal knows
src/data/baseline.ts                              baseline() — what a baseline period is written with
```

- Created on a feature's first real need, never speculatively. `shared/` holds what no app owns (a unique
  name, a date, a 256-character string); one written for an app that a second app needs moves there, never
  copied. A builder is always its app's.
- Before writing a shape, search the app's folders, `shared/` and `src/setup/`. The same shape in two places
  (a full payload, a default profile, an invalid value, a `createValid…` helper) moves to the data layer.
  Fine inline: small deterministic scenario constants, a one-off invalid override, table-driven scenario
  metadata (field names, expected error text).
- **Builder**: reusable structured domain data, valid by default, invalid only through explicit overrides
  (`Partial<T>`); no UI actions, requests or checks; never for one-off payloads, constants or test mechanics.
  An entity shaped differently per layer (an API payload vs form values) gets one builder per layer, sharing
  only neutral constants via a dataset. Setup helpers and clients consume the builder; none keeps a parallel
  default payload.
- **Generator**: unique or formatted primitives only — never a domain object, `process.env` or a check. It
  puts the **`AQA` marker** at the start of every name or text a test creates.
- No random or time-based values inline in specs or Page Objects (`Date.now`, `Math.random`) — a generator.
  `@faker-js/faker` only for a confirmed need for realistic data. A generated email is always
  `aqa-<random>@example.test`; never data that could reach a real person, phone or payment system.
- **No real person's details** in a dataset, builder or spec: no real name, email or account id.
- **The signed-in account's ids come from a fixture** at run time (`customerId`) — never written in a spec,
  title, annotation, log or message, and never a check's expected value (a failure would print them).

```ts
const address = addressBuilder.build({ city: "Berlin" });                                   // good
const address = { street: "Main 1", name: `John ${Date.now()}`, city: "Berlin" };            // bad
```

<!-- pack:hidden-action-example -->
```ts
// bad — the test is about signing in, and signing in is now invisible
loggedInPage: async ({ page }, use) => { await new LoginPage(page).signIn(user); await use(new HomePage(page)); },
// good — the action stays in the test
test("A customer signs in with a valid password", async ({ loginPage }) => { await loginPage.signIn(customer); … });
```

A name needing a past-tense verb (`sortedCatalogPage`, `createdOrder`) is the tell. Name a fixture for what
it **provides**: `catalogPage`, `orders`, `disposableAddress`.

<!-- pack:lowest-mechanism -->
1. disposable or unique data — no cleanup needed
2. the `role` / `session` options — auth as precondition (`specs.md` §Signing in)
3. fixture teardown — a reusable create + delete pair, runs even on failure
4. a `src/setup/<app>/` helper called from a fixture or the spec
5. `beforeEach` — shared read-only context only: open the page and wait for its loaded marker
6. `cleanup.undo(<client>.…Undo(…))` right after a create or change, in the spec
7. `afterEach` — rare, idempotent cleanup that fixture teardown cannot own
8. `beforeAll`/`afterAll` — almost never; only with `mode: "serial"`, one-time read-only bootstrap
9. `globalSetup`/`globalTeardown` — infrastructure only (the template's sweep)

<!-- pack:mocked-route -->
- `mocked`: UI specs only, only the response the screen renders — never in API or E2E, never a success answer
  of the action under test (a mocked "saved" proves nothing; its failure — a 500, then the error and Retry — is
  a case of its own), never inside a Page Object, component or client. `page.route` sits in the spec under
  `// mocked: <why the real state is unreachable>`; it matches the real request path as seen live, as a
  RegExp (`/\/api\/orders(\?|$)/` — a glob's `*` stops at `/`), and the test proves the route was hit (the
  handler counts its calls, checked after the action).
- **A mocked failure looks like the real one**: a server error is a 500 (or the status the case names), never
  a 503 (the client may retry it); a lost connection is `route.abort()`, never `setOffline` or throttling (the
  page may queue the save). The one exception: a case about the page's own offline state (one page-level message
  instead of an error per section) — `context.setOffline(true)`, only after the page's code is loaded (a page never
  opened hangs offline); still never offline to fail a save. A "saving…" state holds the real request until its
  check is done, then releases it; a request still held when the test ends is aborted, never released.

<!-- pack:undo-steps -->
1. The test puts back what it creates or changes: `cleanup.undo(orders.createUndo(id))`,
   `cleanup.undo(profiles.updateUndo(id, before))` right after the change. The client builds that request as
   data (`UndoRequest`: method, path, body, label — no request sent); `cleanup.undo` writes it to
   `state/undo-journal/` (secrets kept by their `.env` name) before the test goes on, and sends it after the
   test as its role (or `{ as }`), newest first, also on failure. `cleanup.add(() => …)` only for what lives
   in this run (a tab, a route) — the gate warns on one that changes the stand. No `let id; try { … } finally
   { … }` for data.

<!-- pack:sweep-step -->
4. The sweep catches the rest, before and after every Playwright run (`npm run data:sweep` alone), for that
   run's apps only: first the undos the journal still holds — any app, nested entities and settings alike,
   newest first, nothing to configure — then the optional `src/data/sweeps.ts` entries (list path,
   `isLeftover` by the marker, delete path, `platform`) for data no journal knows. Kept: an undo younger than
   30 minutes or of a process still running, and an entity whose entry's `createdAt` (a field, or
   `timeInMarker(name)`) is that young — another run may be using it. An undo the stand keeps refusing is
   given up after 3 sweeps or once a day old, said once in the sweep log; a PUT/PATCH over a day old is
   given up unsent (it would undo later changes). The CI templates do not keep `state/`
   between jobs: a CI job cut short falls back to the marker sweep.

<!-- pack:stand-data-bullets -->
- **A kept item's facts** — what the plan records of an item only the tests use and change (its name, the
  children its setup gave it) is case data: a dataset constant, expected with `has:`, proven still there by
  `expectStandData` before the action. What people or the app change (a count, a status), and every fact of a
  real stand item, is read live.
- When it does not: the lookup throws `standDataMissing({ item, problem, needed, checkByHand })`, a
  precondition asserts `expectStandData(holds, { … })` (`src/assertions/shared/stand-data.ts`) — never a plain
  `Error` or `expect`; the report then sorts it under "stand data", not a bug.
- "Any fitting item will do" → search once per worker: `oncePerWorker(key, find)` (`src/setup/once.ts`),
  never a whole-stand scan in every test.

<!-- pack:keep-baseline -->
3. **Keep** them in `src/data/datasets/<app>/<feature>.baseline.ts` through `baseline({ scope, period: { from, to },
   signedOff: { on, by, how }, values })` of `src/data/baseline.ts` (`by` a role, never a name; `how` what they were
   checked against). `qa:gate` fails one without its full sign-off or with a period not yet closed. The test asks the
   app for that period and expects `has: <its values>`.

<!-- pack:own-login -->
- **A project's own login** (neither a form nor a token endpoint — a signed request, a client certificate, a
  custom handshake): `src/setup/auth/project.ts` provides `browserSession` and `apiHeaders` with roles and
  names from the block — no business flows, no credential in it; the user reviews it. `storageState` keeps
  cookies and `localStorage`, not `sessionStorage` — that needs `addInitScript` before `goto`.

<!-- pack:undo-update -->
`cleanup.undo(<client>.updateUndo(id, before))`

<!-- pack:expect-stand-data -->
`expectStandData`

<!-- pack:auth-code -->
`src/setup/auth/`, `auth.fixture.ts`
