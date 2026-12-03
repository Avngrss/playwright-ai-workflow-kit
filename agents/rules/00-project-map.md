---
description: {{pack:description}}
alwaysApply: true
---

# Project map and layout

**`specs/project-map.md` is the single source of truth** — read by the code, `qa:gate` and the scripts:
apps and their `.env` URL names, each app's ```auth block (its optional `tenants:` line too), external systems,
app-wide behaviour, TMS case links, the tracker queue, allowed tags, shared-state locks. Read it before planning or writing tests. Edit
only the section that changes (search first, never a second entry; names only, never a value), new `.env`
names via `npm run env:prepare`, then `npm run qa:gate` (+ `test:list` after Apps, `auth:check` after Auth).
Beside it: `specs/known-bugs.md` (`plans.md`), `docs/test-strategy.md`.

{{pack:layout-the-same-for-one}}

## Apps

- Each app has its own rows, `.env` names, ```auth block, fixtures, folders, projects, report label and tag —
  adding one changes nothing of another. First app `UI_BASE_URL` / `API_BASE_URL`, further `<APP>_UI_URL` /
  `<APP>_API_URL`; never an invented env name, never an API URL derived from a UI URL. A needed app or
  service missing → ask its name and env URL name once. Its Swagger/OpenAPI URL (Docs column) is the primary
  contract source — none → what the user gives, never an invented docs URL.
- A new app: rows → `npm run app:add -- <app>` → its sign-in → its values (`env:prepare`). A spec's folder
  decides its app: its project sets `platform`, and `baseURL`, `page`, `apiRequestContext`, `authHeaders`
  follow it — specs never read env.
- Code of one app imports only its own app's code and the shared folders; shared code imports no app's code.
  One app per test: a journey that must cross two apps is its case's *Not now* `Blocked`, naming both.
- An app whose tenants (stores, projects, organisations) each account lists gets the optional `tenants: GET
  <path> → <id field>, <name field>` line in its ```auth block — `npm run stand:find` searches each of them.

## npm scripts

`npm run help` lists every script with its arguments and what it does (`npm run help -- <word>` for some); each
skill names the script its step needs. After an edit of `agents/` (a rule, skill, command, `mcp.json`):
`npm run agents:sync` — never edit a copy in `.cursor/`, `.claude/` or `.github/`.

{{pack:playwright-projects-and-ci}}
