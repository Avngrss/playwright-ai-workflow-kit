"""The kit's projects in pytest (pytest has none): one set per app of specs/project-map.md — `smoke:<app>` (the stand
smoke), `sign-in:<app>` (the account checks), `api:<app>`, `ui:<app>`, `e2e:<app>`, and the UI tests tagged for them in `firefox:<app>`, `webkit:<app>` (@cross-browser) and
`mobile:<app>` (@responsive). Each test runs once per project it belongs to: the plugin parametrizes it
(`test_x[ui:shop]`), so the names, the results' `project` and core's second pass stay as in the TypeScript pack.
Before the first app is set up: plain `smoke`, `sign-in`, `api`, `ui`, `e2e`, `firefox`, `webkit`, `mobile`.
"""

from __future__ import annotations

import fnmatch
import os
from dataclasses import dataclass

from src.reporting.failure_cause import vocabulary
from src.setup.platforms import default_platform, is_registered, platforms

# Default retries are for the stand's errors only (core's causes.json retryOn): how many, and the error patterns
# pytest-rerunfailures matches (only_rerun) — the same ones playwright.config.ts gives its retries.
_RETRY_ON = vocabulary()["retryOn"]
STAND_ERRORS: list[str] = list(_RETRY_ON["patterns"])

# The template's two smoke files: the stand (smoke:<app>, the app's other tests wait for it) and the accounts
# (sign-in:<app>, after it; nothing waits for them).
SMOKE_FILES = {"stand_smoke_test.py": "smoke", "sign_in_smoke_test.py": "sign-in"}
LAYERS = ("smoke", "api", "ui", "e2e")
BROWSERS = {"firefox": "firefox", "webkit": "webkit", "mobile": "chromium"}
# The phone the mobile project runs as (Playwright's device list).
PHONE = "Pixel 5"


@dataclass(frozen=True)
class Timing:
    """A project's limits, as the TypeScript pack's playwright.config.ts sets them (ms; the test's in seconds)."""

    test_s: int = 30
    action_ms: int = 10_000
    navigation_ms: int = 15_000
    expect_ms: int = 10_000


E2E = Timing(test_s=60, action_ms=15_000, navigation_ms=30_000)


def name(kind: str, app: str) -> str:
    return f"{kind}:{app}" if is_registered() else kind


def kind_of(project: str) -> str:
    return project.split(":", 1)[0]


def app_of(project: str) -> str:
    return project.split(":", 1)[1] if ":" in project else default_platform()


def layer_of(project: str) -> str:
    """The folder under tests/ a project runs: a browser's project runs UI tests, the account checks smoke's."""
    kind = kind_of(project)
    return "ui" if kind in BROWSERS else "smoke" if kind == "sign-in" else kind


def browser_of(project: str) -> str:
    return BROWSERS.get(kind_of(project), "chromium")


def other_browser(project: str) -> str | None:
    """firefox, webkit or mobile for another browser's project; None for the app's own."""
    kind = kind_of(project)
    return kind if kind in BROWSERS else None


def timing_of(project: str | None) -> Timing:
    return E2E if project and kind_of(project) == "e2e" else Timing()


def retries_of(project: str | None) -> int:
    """Retries when the run names none, of the stand's errors only (STAND_ERRORS): smoke never retries, e2e and the rest
    as causes.json retryOn says (CI and a machine apart)."""
    kind = kind_of(project) if project else None
    if kind in ("smoke", "sign-in"):
        return 0
    if kind == "e2e":
        return int(_RETRY_ON["e2e"])
    return int(_RETRY_ON["ci"] if os.environ.get("CI") else _RETRY_ON["machine"])


def projects_of(file: str, tags: list[str]) -> list[str]:
    """The projects a test of `file` (from the test home, `/`) runs in. Each smoke file runs once per app, in its own
    project; a file of an app the map does not list belongs to none."""
    parts = file.split("/")
    if len(parts) < 3 or parts[0] != "tests" or parts[1] not in LAYERS:
        return []
    layer = parts[1]
    apps = [platform.slug for platform in platforms()]
    if layer == "smoke":
        kind = SMOKE_FILES.get(parts[-1])
        return [name(kind, app) for app in apps] if kind else []
    if not parts[-1].endswith(f"_{layer}_test.py"):
        return []
    if is_registered():
        if len(parts) < 4 or parts[2] not in apps:
            return []
        app = parts[2]
    else:
        app = default_platform()
    found = [name(layer, app)]
    if layer == "ui" and "@cross-browser" in tags:
        found += [name("firefox", app), name("webkit", app)]
    if layer == "ui" and "@responsive" in tags:
        found.append(name("mobile", app))
    return found


def matches(project: str, patterns: list[str]) -> bool:
    """A project against `--aqa-project` patterns (`ui*`, `ui:shop`, `*:shop`), case-insensitive as Playwright's."""
    wanted = [each.strip().lower() for pattern in patterns for each in pattern.split(",") if each.strip()]
    return not wanted or any(fnmatch.fnmatchcase(project.lower(), each) for each in wanted)
