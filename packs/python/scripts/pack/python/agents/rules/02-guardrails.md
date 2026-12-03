<!-- The Python pack's part of agents/rules/02-guardrails.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:settings -->
Settings reach tests through the kit's plugin and fixtures (`base_url`, `api_request_context`,
  `auth_headers`; `.env` read by `src/setup/platforms.py`)

<!-- pack:scrub-reporter -->
the kit's pytest plugin with `src/reporting/secret_scrub.py` (after each test's teardown, before any report copies it)

<!-- pack:type-check -->
`pyright` (`npm run typecheck`, `pyproject.toml` `[tool.pyright]`)

<!-- pack:type-check-short -->
without `pyright`

<!-- pack:shared-files -->
the root `conftest.py`, `pyproject.toml`, `src/setup/*.py` and `src/setup/auth/`, `src/reporting/`,
`src/fixtures/*.py`, the files `src/assertions/shared/` came with

<!-- pack:own-files -->
an app's `src/setup/<app>/`, `src/fixtures/<app>/`, `src/assertions/<app>/`, its `tests/<layer>/<app>/conftest.py`,
and a new helper several apps need in `src/assertions/shared/` or `src/data/**/shared/`

<!-- pack:env-read -->
`os.environ` / `os.getenv`
