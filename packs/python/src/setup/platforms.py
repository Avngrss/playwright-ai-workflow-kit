"""The applications of this test home — the `Platform` column of specs/project-map.md §Apps and services, each with
the `.env` names of its web and API addresses. Before the first app is set up the map holds the template's `default`
rows and the projects are plain `smoke`, `api`, `ui`, `e2e`. The addresses come from `.env`, read here — never by a test."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from functools import cache

from src.setup.map_block import ROOT, read_map


@dataclass
class Platform:
    slug: str
    ui: str | None = None
    api: str | None = None


CLASSIC = Platform("default", "UI_BASE_URL", "API_BASE_URL")


@cache
def env() -> dict[str, str]:
    """`.env` of the test home under the process's environment: a variable set in the process wins, as in CI."""
    values: dict[str, str] = {}
    file = ROOT / ".env"
    if file.is_file():
        for line in file.read_text(encoding="utf-8").splitlines():
            match = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", line)
            if not match:
                continue
            value = match.group(2)
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
                value = value[1:-1]
            else:
                value = re.sub(r"\s+#.*$", "", value)
            values[match.group(1)] = value
    return {**values, **{name: value for name, value in os.environ.items() if value}}


@cache
def platforms() -> tuple[Platform, ...]:
    """Every app of the test home, in the map's order."""
    section = re.search(r"^## Apps and services\s*$([\s\S]*?)(?=^## |\Z)", read_map() or "", re.M)
    found: dict[str, Platform] = {}
    for row in (line for line in (section.group(1) if section else "").split("\n") if line.startswith("|")):
        cells = [cell.strip() for cell in row.split("|")[1:]] + ["", "", "", ""]
        slug, kind, env_cell = cells[0], cells[2], cells[3]
        if not slug or slug == "Platform" or re.fullmatch(r"-+", slug):
            continue
        name = re.search(r"`([A-Z0-9_]+)`", env_cell)
        platform = found.setdefault(slug, Platform(slug))
        if name and re.match(r"^ui\b", kind, re.I) and not platform.ui:
            platform.ui = name.group(1)
        if name and re.match(r"^api\b", kind, re.I) and not platform.api:
            platform.api = name.group(1)
    return tuple(found.values()) or (CLASSIC,)


def is_registered() -> bool:
    """The map lists its apps (the first app is set up) — every per-app rule holds from here on."""
    return not all(platform.slug == CLASSIC.slug for platform in platforms())


def is_multi_platform() -> bool:
    return len(platforms()) > 1


def default_platform() -> str:
    return platforms()[0].slug


def platform_of(slug: str) -> Platform:
    for platform in platforms():
        if platform.slug == slug:
            return platform
    apps = ", ".join(platform.slug for platform in platforms())
    raise ValueError(f'App "{slug}" is not listed in specs/project-map.md §Apps and services (apps: {apps})')


def url_of(slug: str, kind: str) -> str | None:
    """An app's address from .env — None when the app has none or it is not set yet. A web app under a path gets a
    trailing slash, so a relative address (`goto("./")`) stays under it."""
    name = getattr(platform_of(slug), kind)
    value = env().get(name, "").strip() if name else ""
    if not value:
        return None
    if not re.fullmatch(r"https?://\S+", value):
        raise ValueError(f'{name} in .env is not an http(s) address: "{value}"')
    if kind == "ui" and re.fullmatch(r"https?://[^/]+/[^?#]*[^/?#]", value):
        return f"{value}/"
    return value


def missing_url(slug: str, kind: str) -> str:
    """Says which .env entry is missing for an app's address — or that the app has no such address at all."""
    name = getattr(platform_of(slug), kind)
    what = "web app" if kind == "ui" else "API"
    app = f" of {slug}" if is_multi_platform() else ""
    if name:
        return f"{name} is not set in .env — the address of the {what}{app} (specs/project-map.md §Apps and services, .env.example)"
    return f"The map lists no {what}{app} (specs/project-map.md §Apps and services) — add its row with the .env name of its address"
