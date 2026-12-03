"""An agent's sandbox (Cursor's) points PLAYWRIGHT_BROWSERS_PATH at an empty Temp\\cursor-sandbox-cache folder. When this
Playwright's Chromium is in the OS cache and not in that folder, the run uses the OS cache's — as the runner does
(scripts/pack/python/run.mjs); when the OS cache lacks it, the sandbox folder (where it was installed) stays."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path


def _os_cache() -> Path:
    home = Path.home()
    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local") / "ms-playwright"
    if sys.platform == "darwin":
        return home / "Library" / "Caches" / "ms-playwright"
    return Path(os.environ.get("XDG_CACHE_HOME") or home / ".cache") / "ms-playwright"


def _required_builds() -> list[str]:
    """The Chromium builds this Playwright runs (`chromium-1248`, `chromium_headless_shell-1248`); none when unreadable."""
    try:
        import playwright

        browsers = json.loads((Path(playwright.__file__).parent / "driver" / "package" / "browsers.json").read_text(encoding="utf-8"))["browsers"]
    except (ImportError, OSError, ValueError, KeyError):
        return []
    return [f"{b['name'].replace('-', '_')}-{b['revision']}" for b in browsers if b["name"] in ("chromium", "chromium-headless-shell")]


def prefer_os_cache_over_sandbox() -> None:
    chosen = os.environ.get("PLAYWRIGHT_BROWSERS_PATH", "")
    if "cursor-sandbox-cache" not in chosen:
        return
    builds = _required_builds()

    def holds(folder: Path) -> bool:
        return bool(builds) and all((folder / build).exists() for build in builds)

    if not holds(Path(chosen)) and holds(_os_cache()):
        del os.environ["PLAYWRIGHT_BROWSERS_PATH"]
