"""The test home's root conftest: the kit's pytest plugins, in order — src/reporting/plugin.py (the kit's markers,
projects, selection, retries, locks, the test's deadline and the run summary), then the fixture chain from its base
(src/fixtures/base.py: pytest-playwright's browser set by the test's project). Each app's own fixtures join through
its tests' conftest (tests/<layer>/<app>/conftest.py)."""

pytest_plugins = ["src.reporting.plugin", "src.fixtures.base"]
