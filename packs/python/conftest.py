"""The test home's root conftest: the kit's pytest plugins, in order — src/reporting/plugin.py (the kit's markers,
projects, selection, retries, locks, the test's deadline, the sweep around the session and the run summary), then the
fixture chain from its base: base (pytest-playwright's browser set by the test's project) → reporting (known bugs) →
api (`api_request_context`) → auth (`role`, `session`, the signed-in `storage_state`, `auth_headers`) → data
(`cleanup`) → pages (`page`, `answer_to`, `answers_to`, `answer_to_on`, `page_as`, `sign_in`). Each app's own
fixtures join through its tests' conftest (tests/<layer>/<app>/conftest.py), so only that app's tests see them."""

pytest_plugins = [
    "src.reporting.plugin",
    "src.fixtures.base",
    "src.fixtures.reporting",
    "src.fixtures.api",
    "src.fixtures.auth",
    "src.fixtures.data",
    "src.fixtures.pages",
]
