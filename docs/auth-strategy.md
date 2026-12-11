# Auth strategy

This guide explains how the tests sign in. Each app has one ```auth block in `specs/project-map.md`
§Auth. The template's sign-in code (`src/setup/auth/` and the auth fixture, `src/fixtures/auth.fixture.ts` /
`auth.py`) reads that block and nothing else, so specs never sign in by hand. The setup skill §3
(`/setup sign-in`) writes the block. Its full format, the `api:` modes and roles are in the
[setup skill](../agents/skills/setup/SKILL.md) §4; what the sign-in code guarantees is in
[`data-and-fixtures.md`](../agents/rules/data-and-fixtures.md) §Sign-in setup.

## The ```auth block

```auth
platform: shop
ui: form
start: ${UI_BASE_URL}
step: fill "Email" with login
step: click "Next"
step: fill password with password
step: click "Log in"
signed in when: url starts with ${UI_BASE_URL}
login: ${SHOP_LOGIN}
password: ${SHOP_PASSWORD}

api: session-token
session token: localStorage oidc.user:* access_token
session check: ${API_BASE_URL}/me
```

- The block holds `.env` **names** (`${NAME}`), never values. You type the values into `.env`.
- With no block, sign-in is not set up yet, and the sign-in smoke is skipped.
- `ui: none` together with `api: none` means a public app; the tests run signed out. It has no account checks: its
  smoke is the stand smoke alone (the map's `alive:` lines, or its address opening). Any
  set-up app lists only the checks its block has: no web sign-in (`ui: none`) → no web or signed-out test,
  no API sign-in (`api: none`) → no API test.
- An app open to visitors that also has accounts (a shop, a portal) names a page only a signed-in user may
  open: `members only: ${UI_BASE_URL}/account`. Its home page looks the same signed in and out, so the sign-in
  smoke checks there: a visitor is sent to the sign-in page, a signed-in user stays.
- An app whose accounts each open several tenants (stores, projects, organisations) may add one optional
  line saying how the app lists them: `tenants: GET /api/stores → id, name` (the id and name fields of each
  entry), or `tenants: GET /api/account → stores[].id, stores[].name` when the list is a field of the
  answer. `npm run stand:find` then searches every account × tenant for the data a case needs before the
  case is called blocked (read-only, each account signed in as the tests do).

## UI sign-in

| `ui:` | When |
|---|---|
| `form` | The sign-in page, written as steps a person takes: `fill "<field>" with login`, `click "<button>"`, `wait for "<text>"`, then `signed in when:` a URL or a text only the app shows |
| `custom` | Neither a form nor a token endpoint, such as a signed request or a client certificate. The agent writes `src/setup/auth/project.ts` / `project.py` as project code for you to review |
| `none` | An API-only or public app |

## API sign-in

The setup skill (§3.5) picks the API mode from facts it can see: the provider's discovery document,
the app's own requests, and the contract's `securitySchemes`. It runs at most one trial sign-in to
test a mode. Most web apps need nothing beyond the test account.

| `api:` | What API tests depend on |
|---|---|
| `key` / `basic` | a key in `.env` / the account |
| `token` | the identity provider only, with no browser. Uses a password grant with the app's client id, or a test client the team gives |
| `refresh-token` | one browser sign-in, then new tokens over HTTP |
| `login-request` | the app's own sign-in request, with no browser: the cookie it sets, or the token its answer holds (`session from: json <field>`) |
| `session-token` | the UI sign-in, once per run: the token that the signed-in app keeps (`session token: <storage> <key> [<field>]` — without a field, the entry itself is the token) |
| `session-cookies` | the UI sign-in's cookies |
| `custom` / `none` | `project.ts` (`project.py`) / nothing |

API specs never sign in themselves. They get credentials only from the `authHeaders` fixture (`auth_headers`).
The sign-in code uses a browser only for the `session-*` and `refresh-token` modes, once per run.

## Roles

- One test account by default. Add more accounts only when a case needs different rights.
- A further role adds its own lines to the block (`login member: ${APP_MEMBER_LOGIN}`,
  `password member: ${APP_MEMBER_PASSWORD}`) and its `.env` entries. The first account's lines stay
  as they are, and no code changes.
- A spec picks the role (table below). The `page`, the Page Objects and the API headers follow the role;
  the role `none` runs signed out.
- A role whose `.env` entries are empty blocks its cases until you fill them.
- An E2E journey with several roles opens one browser context per role. An action's answer on another role's
  page is taken with the answer check's "on another page" form (table below): the same checks; the plain one
  hears only the test's own page.

| | TypeScript | Python |
|---|---|---|
| a role | `test.use({ role: "member" })` | `@use(role="member")` on the test or its class |
| its own session | `test.use({ session: "own" })` | `@use(session="own")` |
| signed out, then signed in by the test | `{ session: "signed-out" }` + `await signIn()` | `session="signed-out"` + `sign_in()` |
| API headers | `authHeaders` | `auth_headers` |
| an action's answer / on another page | `answerTo` / `answerToOn(<page>)` | `answer_to` / `answer_to_on(<page>)` |

## Saved sessions — `state/`

- Each role signs in once per run, and all workers share that session. The session is saved in the
  git-ignored `state/` folder until it nears expiry, and re-checked with `session check:`.
  - `state/<app>.<role>.<host>.session.json` — the browser session
  - `.api.json` — API headers
  - `.refresh.json` — the refresh token
- A test that signs out, changes the password or ends sessions takes its own session, or starts
  signed out and signs in itself when signing in is the case itself (§Roles, the table). `qa:gate` fails such a test that
  uses the shared session.
- A saved session can hide a broken sign-in while tests are being written. So when a run checks a test
  written or changed under a further role (not the first account), `npm run verify -- … --fresh-role <role>`
  moves that role's saved files aside (`<file>.aside` — never deleted), and the role signs in afresh once; what
  the run did not write again comes back after it. A
  refused sign-in (`*.failed.json`) is never moved: it stays paused.

## A refused password is never retried

Every wrong password counts toward the account's lockout, whether the tests or you typed it.

- A refused sign-in is recorded in `state/<app>.<role>.<host>.failed.json`, as a hash, never the
  values. The code never tries the same login and password again.
- What to do:
  1. Run `npm run auth:check`. It names a value `.env` reads cut short, such as a `#` outside quotes,
     without showing the value.
  2. Sign in **once by hand**, in a private window, with the same values.
  3. If it fails by hand too, the password is wrong or the account is locked. That is the team's to
     fix: ask for the right password, a reset or an unlock.
  4. Only if it works by hand, delete that account's `*.failed.json` and run once more.
- Never delete a `*.failed.json` to try a password you have not checked.

## Commands

```bash
npm run auth:check                         # which login entries in .env are empty — names only
npm run auth:check -- shop:member          # one role of one app (also: -- shop, -- member)
npm run auth:sign-in -- shop               # sign the first account in (what the smoke checks)
npm run auth:sign-in -- shop member        # one role; "all" for every role of the app
npm run test:app -- shop smoke             # the app's smoke: the stand check, the account checks, its @smoke tests
npm run stand:find -- shop --in "GET /api/stores/{tenant}/orders" --where "status=Paid"
                                           # every account × tenant searched for stand data — read-only
```

The sign-in smoke checks the first account only: the web app, the API session, and a signed-out
redirect. Further roles are checked with `auth:sign-in`. It runs in its own project (`sign-in:<app>`) after the
stand smoke, and nothing waits for it: a refused sign-in fails only its role's tests. A role with no credentials in
this machine's `.env` is skipped, not red — the run's summary names it in one 🔑 line with the names to fill; on CI
and under `auth:sign-in` it fails. "Is the stand alive?" is the stand smoke's, with no account.

## Several apps

- Each app has its own block, starting with `platform: <app>`.
- An app on the very same sign-in service (the same sign-in page host) says `sign-in like: <app>`
  and writes only what differs. It tries the first app's account once. If that account is refused,
  you add an account of its own.
- One app's broken sign-in stops only that app's tests.

## What blocks sign-in

The setup skill (§3.4) reports these and never works around them:

| Found | Needed from the team |
|---|---|
| A one-time code (SMS or authenticator) | A test account without 2FA, or a test token endpoint |
| A captcha | A test bypass |
| SSO buttons only | A test user with a password, or a test token endpoint |
| Sign-in by e-mail link | Another way for tests to sign in |

Secrets and `.env`: [Security and data](security-data-handling.md).
