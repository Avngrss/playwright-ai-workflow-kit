"""Is the stand alive? What an app's ```app-wide block of specs/project-map.md says it means, with no account and
no sign-in: an app with no login, its own login, or accounts this machine has no credentials for is checked the same
way. One line per check:

    alive: page <path>                       the web app opens there: it answers, not a 5xx or no answer
    alive: page <path> text "<text>"         … and shows that text (a sign of the real app, not a proxy's page)
    alive: GET <path>                        the API answers there with no credentials: anything but a 5xx
    alive: GET <path> → <status>             … with that status (a health address: `GET /health → 200`)

No line: the web app's address opens (`page /`), or — an app with no web UI, or no web address in this machine's .env
while its API's is there — the API's (`GET /`). A 401 or a redirect to a sign-in page is alive: the stand answered, the
sign-in is the account checks' (tests/smoke/sign_in_smoke_test.py). The TypeScript pack's src/setup/stand-alive.ts.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urljoin

from src.setup.map_block import read_map_block
from src.setup.platforms import missing_url, platform_of, url_of

FORMS = 'alive: page <path> [text "<text>"] · alive: GET <path> [→ <status>]'
PAGE = re.compile(r'^page\s+(/\S*)(?:\s+text\s+"([^"]+)")?$')
REQUEST = re.compile(r"^(GET|HEAD)\s+(/\S*)(?:\s*(?:→|->)\s*(\d{3}))?$")


@dataclass(frozen=True)
class AliveCheck:
    kind: str  # "page" | "api"
    method: str  # "GET" | "HEAD"
    path: str
    line: str  # the line as the map writes it — the step's name
    status: int | None = None
    text: str | None = None
    error: str | None = None  # a line not of the forms above: the check fails and says so


def alive_checks(platform: str) -> list[AliveCheck]:
    """An app's alive checks, read when the tests are collected — never raises, so a wrong line fails only its check."""
    lines = (read_map_block("app-wide", platform) or {}).get("alive", [])
    if lines:
        checks = []
        for line in lines:
            page = PAGE.match(line)
            request = REQUEST.match(line)
            if page:
                checks.append(AliveCheck("page", "GET", page.group(1), f"page {page.group(1)}", text=page.group(2)))
            elif request:
                status = int(request.group(3)) if request.group(3) else None
                checks.append(AliveCheck("api", request.group(1), request.group(2), line, status=status))
            else:
                checks.append(AliveCheck("page", "GET", "/", line, error=f'Unknown line "alive: {line}" in specs/project-map.md (app-wide) — {FORMS}'))
        return checks
    app = platform_of(platform)

    def is_set(kind: str) -> bool:
        try:
            return bool(url_of(platform, kind))
        except ValueError:
            return True  # a malformed address: the check names it

    web = bool(app.ui) and (is_set("ui") or not app.api or not is_set("api"))
    return [AliveCheck("page", "GET", "/", "page /") if web else AliveCheck("api", "GET", "/", "GET /")]


def alive_url(platform: str, check: AliveCheck) -> str:
    """The full address a check calls — or the readable reason there is none (its .env entry not set)."""
    kind = "ui" if check.kind == "page" else "api"
    base = url_of(platform, kind)
    if not base:
        raise ValueError(missing_url(platform, kind))
    # The base's own path is kept (`https://host/app/` + `/health` → `https://host/app/health`).
    return urljoin(base if base.endswith("/") else f"{base}/", check.path.lstrip("/"))


def not_alive(check: AliveCheck, url: str, status: int) -> str | None:
    """What a check's answer means: None = alive, else why not (the words the run's summary reads as the stand's)."""
    if check.status is not None:
        return None if status == check.status else f'{check.method} {url} answered {status}, expected {check.status} (specs/project-map.md app-wide "alive:")'
    if status >= 500:
        what = "The page" if check.kind == "page" else check.method
        return f"{what} {url} answered {status} — the stand is down or deploying"
    return None


def unreachable(url: str, error: BaseException) -> str:
    """A network error in the words the summary reads as the stand's: "Could not reach …"."""
    first = str(getattr(error, "message", None) or error).split("\n")[0]
    return f"Could not reach {url}: {first}"
