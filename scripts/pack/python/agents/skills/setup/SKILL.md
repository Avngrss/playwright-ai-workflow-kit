<!-- The Python pack's part of agents/skills/setup/SKILL.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:add-an-app-a-fresh -->
## 2. Add an app — a fresh clone first

0. **A fresh clone** (no `node_modules`, no `.venv`) — `npm install` first (its postinstall builds `.venv` from
   `pyproject.toml` with Python 3.11+ and fetches the Chromium this Playwright runs; no Python → it prints the
   install line: say it to the user), then `npm run test:list` and `npm run qa:gate` must pass with no feature tests
   (the template's stand and sign-in smoke are listed, skipped until an app is set up and has an ```auth block); a failure there is reported
   as it is, not worked around.
   Not a fresh clone → no `npm install` again for browsers. Browsers are never installed by hand (`playwright install`
   puts them where the agent's sandbox points PLAYWRIGHT_BROWSERS_PATH, an empty folder): the kit's runs use the OS
   cache's build; `npm run browsers:install` only when a kit run still says Chromium is missing. PLAYWRIGHT_BROWSERS_PATH
   is not `.env` — addresses and accounts live there, browsers never.
1. **The address** — from the user's words; otherwise one message, then wait:

   > **New app — its address.**
   > Reply with the URL of the app you want to test (for example its dev or QA environment). I'll find
   > out the rest myself: its API, and whether it signs in like `<the first app>`.

   (For the very first app say "the application you are testing" and leave out the last clause.)
2. **Its slug** — kebab-case: the user's name for it (`crm`, `order-desk`), else from its title or host ("Order
   Desk" → `order-desk`). Never a separate question: the report names it and the user may rename it there. Its
   support folders under `src/` take the slug in snake_case (`order_desk`).
3. **Its rows** in §Apps and services (§5). **First app** (only the template's `default` rows) — they become this
   app's: `| <app> | <app>-web | UI | UI_BASE_URL | — | … |`, `| <app> | <app>-api | API | API_BASE_URL | — | … |`;
   no API of its own (§3.3 step 3 finds no data request) → the API row goes, then `npm run env:prepare -- --drop
   API_BASE_URL`. **Further app** — rows of its own: `| <app> | <app>-web | UI | <APP>_UI_URL | — | … |`; its
   API row (`<APP>_API_URL`) once its API is found (§3.3 step 3). Rows of other apps are not edited.
4. **Save the address** as given: `npm run env:prepare -- <its UI env name>=<url>`. An app under a path
   (`https://host/shop`) is opened there (`ui.md` §Opening a page).
5. **Its fixtures**: `npm run app:add -- <app>` — `src/fixtures/<app_snake>/data.py`, `pages.py` and `test.py` (the
   grammar its specs import, and `case_links`), and `tests/<api|ui|e2e>/<app>/conftest.py` handing the app's
   fixtures to its tests only; it refuses an app the map does not list (rows first) and keeps files that exist.
   Its other folders appear with the first plan and test, never in advance.
6. **Its sign-in** → §3: the first app from §3.1 (the offer); a further app from §3.8.
7. **Its test id attribute** — on the first page the app shows (signed in when it signs in: the saved session), count
   the marked elements with the MCP's evaluate (no MCP: `page.evaluate` in the saved-session script, `live-app.md`):
   `() => Object.fromEntries(['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy'].map((a) => [a, document.querySelectorAll('[' + a + ']').length]))`
   (the page's own JavaScript, passed as it is). The most used one, when it is not `data-testid` → a
   `test id: <attribute>` line in the app's ```app-wide block (§5). None on that page → nothing written; a
   feature's live check looks again (`live-app.md`). **Its time zone and language** — the page's `<html lang>` and
   the user's words give `locale:` / `timezone:` lines in the same block when the app clearly serves one region
   (`lang="de"`, "our users are in Berlin"); otherwise nothing is written and the defaults hold (UTC, en-US) — never
   a question.
8. **First smoke** — `npm run test:app -- <app> smoke` green (§3.7), then `npm run qa:gate`.
9. **Report** — the §3.4 shape; **Done** also says: App `<app>` — its tests go to `tests/<layer>/<app>/` (another
   name? say it now) · signs in like `<other app>` — the same test account | its own (`<APP>_LOGIN`) · from the
   second app on, `npm run test:app -- <app>` runs only this app (pytest `--aqa-project="*:<app>"`),
   `npm run test:ui` every app, and this app's report is `reports/allure/html/awesome-<app>/` · the CI line `env:prepare`
   printed (what to create in the repository settings), when it printed one. **A rename** said there → the slug
   changes in its rows, its block's `platform:` line, the `src/fixtures/<app_snake>/` folder, the
   `tests/<layer>/<app>/` folders of its conftests and any `.env` names made for it (new names prepared with
   `env:prepare`; a secret the user already typed is moved by the user); nothing else exists yet.
10. Next: `/plan` for the app's first feature.

<!-- pack:when-neither-universal-client-fits -->
### 3.6 When neither universal client fits

Neither a form nor a token endpoint (a signed request, a client certificate, a custom SSO handshake), or sign-in code
the user points at → write or port `src/setup/auth/project.py` with `browser_session(browser, role, platform)` and
`api_headers(browser, role, platform)` (`ui: custom` / `api: custom`), as `data-and-fixtures.md` §Sign-in setup says
for a project's own login; the report says plainly it is project code for the user to review.

<!-- pack:verify-not-done-until-this -->
### 3.7 Verify — not done until this passes

1. `npm run auth:check` — ✓ for the account (every role, when there are roles).
2. The sign-in smoke is the template's `tests/smoke/sign_in_smoke_test.py` — skipped until the block exists, **never
   edited or replaced**. It stops nothing (its own project, `sign-in:<app>`): "is the stand alive?" is the template's
   `tests/smoke/stand_smoke_test.py` (the map's `alive:` lines, no account), which the app's tests wait for — write an
   `alive:` line when the address alone is no sign of the real app (a proxy's page, a health address). Everything app-specific comes from the block: `signed in when:` (it must tell the app from a
   sign-in page on the same host — e.g. `url starts with ${UI_BASE_URL}/app`, or a `text "…"` only the app shows)
   and `session check:` (a cheap "who am I" API request found in the signed-in app's requests and confirmed in the
   contract). It checks the first account only, on purpose.
3. Run it, this app only: `npm run test:app -- <app> smoke`. No API base yet → the UI test first (`-g "web app"`),
   then §3.3 step 3, then the whole file. With roles, `npm run auth:sign-in -- <app> all` signs each one in the same
   way (the stand smoke runs first). A public app (`ui: none` + `api: none`) has no account checks: its smoke is the
   stand smoke alone. **Green = at least one test passed** — a run of skips only is not a smoke: the block or the app's rows are
   wrong.

A failure is reported, not retried — the code never repeats a refused sign-in with the same login and password.
Turn its message into this shape:

> **API sign-in check failed**
> - Request: `GET /api/users/me` as the test account
> - Status: **401 Unauthorized**, reason: `invalid_token: audience mismatch`
> - Needed: the token is issued for a different API — ask the team for the right scope or audience.
> - UI tests are not affected.

| The run says | Tell the user |
|---|---|
| `needs X, Y in .env` | which entries are still empty |
| `did not get signed in … showing "…"` | what the page shows: a form with an error → check the login and password in .env; a code, captcha or SSO page → a blocker (§3.4) |
| `Login step … found nothing to click … buttons "…"` | a step label in the block is wrong: fix it from the listed buttons, run once more — not a refusal, nothing paused |
| `invalid_client` | wrong client id or secret |
| `unauthorized_client` / `unsupported_grant_type` | this client may not get tokens this way — the team decides |
| `invalid_grant` | wrong login or password, or the account is locked |
| `invalid_scope` | a scope this client may not ask for |
| 401 with a reason | the server's reason (`WWW-Authenticate`) and what it implies |
| 403 | signed in, but the user lacks rights — a permissions question |

**A wrong password, in this order:** `npm run auth:check` first (it names, without showing, a value `.env` reads cut
short — a `#` outside quotes); then the user signs in **once** by hand in a private window with the same values.
Fails by hand too → the password is wrong for this service: ask for the right one or a reset; a locked account → the
team unlocks it — never "try again". Works by hand → only then delete that account's `state/*.failed.json` and run
once more. A new password in `.env` gets one attempt on its own. Never loop.

<!-- pack:starter-conversion -->
## 6. Starter conversion

Turning a project back into the reusable kit — asked in words, no command of its own. Inventory and classify
every file — **keep** (rules, skills, commands, reusable docs, package and config files such as `package.json`,
`pyproject.toml`, the root `conftest.py`, `.gitignore` and a generic `.env.example`, generic scripts and workflow
templates, the shared stand and sign-in smoke, `agents/mcp.json` with safe MCP only) · **remove** (tests, the app conftests
under `tests/<layer>/<app>/`, plans, `src/<kind>/<app>/` folders, the product's map rows and blocks, known-bug rows,
`src/**` code bound to the product even in a generic folder, sample tests not marked as templates, visual snapshot
folders (`__screenshots__/`), product-only docs and URLs, committed credentials or sessions, app-specific CI) ·
**generated** (`state/`, `reports/allure/**`, `reports/run-summary.*`, `test-results/`, `.venv/`, `__pycache__/`,
`.pytest_cache/`, `.playwright-mcp/`, scratch scripts and dumps, traces, videos, logs, a local `.env` — delete or
ignore) · **unsure** (ask, never delete); `.github/**` per file. Nothing is deleted before the user decides on the
lists; then `npm run test:list` and `npm run qa:gate`. The map and known-bugs become blank templates,
`src/data/sweeps.py` an empty `SWEEPS` list; `docs/test-strategy.md` is the kit's own file, kept as the kit ships it
(a product fact written into it goes, never a blank to fill). Report Removed · Preserved · Unsure · Verification ·
Remaining risks; not complete while unsure files remain unless the user accepted it.

<!-- pack:smoke-trial -->
`npm run test:app -- <app> smoke --no-deps -g "data requests"`

<!-- pack:smoke-trial-borrowed -->
`npm run test:app -- <app> smoke -g "web app"`

<!-- pack:use-role -->
`@use(role="<role>")`

<!-- pack:auth-config-file -->
`src/setup/auth/auth_config.py`

<!-- pack:project-file -->
`project.py`

<!-- pack:runner-config -->
the kit's pytest plugin (`src/reporting/projects.py`)

<!-- pack:app-wide-file -->
`src/setup/app_wide.py`
