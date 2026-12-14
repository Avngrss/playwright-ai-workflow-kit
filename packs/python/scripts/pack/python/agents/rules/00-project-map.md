<!-- The Python pack's part of agents/rules/00-project-map.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
The project map (specs/project-map.md) and the test home's layout — folders per app, area and feature, app boundaries, apps and their URLs, tenants, npm run help for the npm scripts, the kit's test projects, CI

<!-- pack:layout-the-same-for-one -->
## Layout — the same for one app or ten

`<app>` = a `Platform` slug of §Apps and services; `<area>` = a product area grouping features (`account`);
`<feature>` = one feature, tab or section (`addresses`); E2E has no feature level — a journey crosses
features of one area. `qa:gate` (`layout.mjs`) fails any other place, depth or name. Folders under `tests/` keep
the kebab slugs (`tests/ui/order-desk/…`); under `src/` the app's folder is its slug in snake_case
(`src/pages/order_desk/`) — Python imports need identifiers.

| What | Where |
|---|---|
| plan / E2E journey plan | `specs/<app>/<area>/<feature>/<feature>.md` / `specs/e2e/<app>/<area>/<journey>.md` |
| API / UI spec | `tests/<api\|ui>/<app>/<area>/<feature>/<feature_snake>_<api\|ui>_test.py` |
| E2E spec | `tests/e2e/<app>/<area>/<journey_snake>_e2e_test.py`, named after its outcome |
| smoke | only the template's `tests/smoke/stand_smoke_test.py` and `tests/smoke/sign_in_smoke_test.py` |
| Page Objects / components | `src/pages/<app>/*_page.py` / `src/components/<app>/*_component.py` (a design system several apps share: `src/components/<library>/`) |
| API clients | `src/api/clients/<app>/<area>_client.py`, the generated `contract.py` beside them |
| data | `src/data/builders/<app>/*_builder.py`, `src/data/generators\|datasets/<app\|shared>/*_generator\|_dataset.py`, `src/data/sweeps.py` |
| assertions / setup | `src/assertions/<app\|shared>/*.py` / `src/setup/<app>/*.py` |
| an app's fixtures | `src/fixtures/<app>/{data,pages,test}.py`, and `tests/<api\|ui\|e2e>/<app>/conftest.py` handing them to its tests |
| reporting, logging, security / sessions | `src/reporting/`, `src/logging/`, `src/security/` / only the git-ignored `state/` |

- Folders under `tests/` and `specs/` are kebab-case, by feature (tickets are links in the plan), never generic
  (`misc`, `common`, `shared`, `all`, `other`, `temp`, `helpers`, `tests`). A plan and its specs share the slugs;
  a spec is named after its folder in snake_case (`<feature>_…`, or `<feature>_<more>_…` for a second file), never
  a second folder for one feature. One plan per page or request set. Reuse the app's existing slugs. Visual
  baselines stay next to their spec (`__screenshots__/`).
- Modules are snake_case with the kind as suffix (`_page.py`, `_component.py`, `_client.py`, `_builder.py`,
  `_generator.py`, `_dataset.py`); Page Object classes end in `Page`, components are named after the block
  (`OrderTable`), a client is one class per API area (`OrdersClient(api_request_context, auth_headers)`).
  Imports are absolute from the home (`from src.pages.shop.cart_page import CartPage`), never relative from specs.
  Every folder under `src/` is a package (`__init__.py`); folders under `tests/` never are.
- No `utils/`, `helpers/`, `common/`, `schemas/`, `domain/` or any folder outside the layout; cross-page
  flows stay in the spec, each page through its own Page Object. A domain-flow layer is a template change
  proposed to the kit's owner, never added in a project — only when one cross-page workflow repeats in many
  specs, Page Objects start calling unrelated pages, or fixtures start running business scenarios.

<!-- pack:playwright-projects-and-ci -->
## Test projects and CI

The kit's pytest plugin (`src/reporting/plugin.py`, `src/reporting/projects.py`) builds them per app from the map:
`smoke:<app>` (the stand smoke, no account; it runs first, and a failed one skips the app's other tests, so a dead
stand stops only that app), `sign-in:<app>` (the account checks, after it; nothing waits for them), `api:<app>`, `ui:<app>` (desktop Chrome 1280×720), `e2e:<app>`, and for tagged UI tests only
`firefox:<app>`, `webkit:<app>` (`@cross-browser`), `mobile:<app>` (Pixel 5, `@responsive`); no `:<app>` before
the first app. Each test runs once per project it belongs to (`test_x[ui:shop]` in pytest's id); pytest's own
settings sit in `pyproject.toml` `[tool.pytest.ini_options]`. Any other project is a plugin change the user
approves. CI (`.github/workflows/playwright.yml` or `ci/gitlab/gitlab-ci.yml`) reads URLs and accounts from CI
variables with the map's `.env` names; `env:prepare` adds a new name to GitHub's workflow and prints what the user
creates in the repository settings — the summary passes that line on.
