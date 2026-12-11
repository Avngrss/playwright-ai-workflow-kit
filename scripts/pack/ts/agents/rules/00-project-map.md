<!-- The TypeScript pack's part of agents/rules/00-project-map.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
The project map (specs/project-map.md) and the test home's layout — folders per app, area and feature, app boundaries, apps and their URLs, tenants, npm run help for the npm scripts, Playwright projects, CI

<!-- pack:layout-the-same-for-one -->
## Layout — the same for one app or ten

`<app>` = a `Platform` slug of §Apps and services; `<area>` = a product area grouping features (`account`);
`<feature>` = one feature, tab or section (`addresses`); E2E has no feature level — a journey crosses
features of one area. `qa:gate` (`layout.mjs`) fails any other place, depth or name.

| What | Where |
|---|---|
| plan / E2E journey plan | `specs/<app>/<area>/<feature>/<feature>.md` / `specs/e2e/<app>/<area>/<journey>.md` |
| API / UI spec | `tests/<api\|ui>/<app>/<area>/<feature>/<feature>.<api\|ui>.spec.ts` |
| E2E spec | `tests/e2e/<app>/<area>/<journey>.e2e.spec.ts`, named after its outcome |
| smoke | only the template's `tests/smoke/stand.smoke.spec.ts` and `tests/smoke/sign-in.smoke.spec.ts` |
| Page Objects / components | `src/pages/<app>/*.page.ts` / `src/components/<app>/*.component.ts` (a design system several apps share: `src/components/<library>/`) |
| API clients | `src/api/clients/<app>/<area>.client.ts` |
| data | `src/data/builders/<app>/*.builder.ts`, `src/data/generators\|datasets/<app\|shared>/*.generator\|dataset.ts`, `src/data/sweeps.ts` |
| assertions / setup | `src/assertions/<app\|shared>/*.ts` / `src/setup/<app>/*.ts` |
| an app's fixtures | `src/fixtures/<app>/{data.fixture.ts,pages.fixture.ts,test.ts}` |
| reporting, logging, security / sessions | `src/reporting/`, `src/logging/`, `src/security/` / only the git-ignored `state/` |

- Folders are kebab-case, by feature (tickets are links in the plan), never generic (`misc`, `common`,
  `shared`, `all`, `other`, `temp`, `helpers`, `tests`). A plan and its specs share the slugs; a file is named
  after its folder (`<feature>…`, or `<feature>-<more>…` for a second file), never a second folder for one
  feature. One plan per page or request set. Reuse the app's existing slugs. Visual baselines stay next to
  their spec (`<spec>-snapshots/`).
- Files are kebab-case with the kind as suffix (`.page.ts`, `.component.ts`, `.client.ts`, `.builder.ts`,
  `.generator.ts`, `.dataset.ts`, `.fixture.ts`); Page Object classes end in `Page`, components are named
  after the block (`OrderTable`), a client is one function per API area (`ordersApi(request, headers)`).
  Imports are root-relative (`src/…`), never `../../..` from specs.
- No `utils/`, `helpers/`, `common/`, `schemas/`, `domain/` or any folder outside the layout; cross-page
  flows stay in the spec, each page through its own Page Object. A domain-flow layer is a template change
  proposed to the kit's owner, never added in a project — only when one cross-page workflow repeats in many
  specs, Page Objects start calling unrelated pages, or fixtures start running business scenarios.

<!-- pack:playwright-projects-and-ci -->
## Playwright projects and CI

`playwright.config.ts` builds them per app from the map: `smoke:<app>` (the stand smoke, no account; the app's other
projects wait for it, so a dead stand stops only that app), `sign-in:<app>` (the account checks, after it; nothing
waits for them), `api:<app>`, `ui:<app>` (desktop Chrome
1280×720), `e2e:<app>`, and for tagged UI tests only `firefox:<app>`, `webkit:<app>` (`@cross-browser`),
`mobile:<app>` (Pixel 5, `@responsive`); no `:<app>` before the first app. Any other project is a config
change the user approves. CI (`.github/workflows/playwright.yml` or `ci/gitlab/gitlab-ci.yml`) reads URLs and
accounts from CI variables with the map's `.env` names; `env:prepare` adds a new name to GitHub's workflow and
prints what the user creates in the repository settings — the summary passes that line on.
