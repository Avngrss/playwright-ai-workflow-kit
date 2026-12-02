"""The kit's own pytest units of the Python pack's support code (run by bin/test/python-units.test.mjs in a temp test home
holding the pack's src/): a map written per test, the .env read again, each module's cache emptied."""

from collections.abc import Callable, Iterator

import pytest

from src.setup import app_wide, platforms
from src.setup.auth import auth_config
from src.setup.map_block import ROOT

APP_MAP = """# Project map

## Apps and services

| Platform | Name | Kind | Env URL name | Docs | Notes |
|---|---|---|---|---|---|
| shop | shop-web | UI | `SHOP_URL` | — | |
| shop | shop-api | API | `SHOP_API_URL` | — | |

## Auth

{auth}
"""


def _forget() -> None:
    platforms.platforms.cache_clear()
    platforms.env.cache_clear()
    auth_config.clear_cache()
    app_wide._cache.clear()


@pytest.fixture
def home_map(monkeypatch: pytest.MonkeyPatch) -> Iterator[Callable[..., None]]:
    """`home_map(auth_block, SHOP_URL="http://…")` — the map with one app and its ```auth block, and .env values."""
    file = ROOT / "specs" / "project-map.md"

    def write(auth: str = "", **values: str) -> None:
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(APP_MAP.replace("{auth}", auth), encoding="utf-8")
        for name, value in values.items():
            monkeypatch.setenv(name, value)
        _forget()

    yield write
    file.unlink(missing_ok=True)
    _forget()
