"""The second net after an interrupted run: AQA-marked entities a run cut short left on the stand (src/data/sweeps.py),
removed through each app's API, signed in as that app's default role the same way the tests are."""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from src.logging.safe_logger import safe_logger
from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import Account, auth_config
from src.setup.platforms import default_platform, is_registered, missing_url, url_of
from src.setup.runtime import LaunchOnDemand, playwright

Entity = dict[str, Any]
# An AQA entity younger than this is kept — a parallel run (another worktree, another CI job) may still be using it.
SWEEP_MIN_AGE_MINUTES = 30


@dataclass(frozen=True)
class Sweep:
    """One kind of entity the suite creates, and how its leftovers are found and removed.

    label        what is swept, for the log ("Note")
    list_path    GET path, relative to the app's API address, that returns a list of the entities
    is_leftover  True only for entities this suite created — the AQA marker its generators put in the name
    delete_path  DELETE path for one entity
    describe     one line naming the entity in the log
    platform     the app whose API lists and deletes it — every entry says it once the map lists its apps
    created_at   when the entity was made (epoch ms): a field of its own, or the time its AQA name carries
                 (`time_in_marker(item["name"])`); with it, an entity younger than SWEEP_MIN_AGE_MINUTES is kept
    """

    label: str
    list_path: str
    is_leftover: Callable[[Entity], bool]
    delete_path: Callable[[Entity], str]
    describe: Callable[[Entity], str]
    platform: str | None = None
    created_at: Callable[[Entity], float | None] | None = None


def time_in_marker(text: Any) -> float | None:
    """The time an AQA name carries: a base-36 run of 12 characters or more whose first 8 are the time in ms in base 36
    (the time-and-random tail of a unique value); None when none reads as a time between 2020 and tomorrow. The latest
    one wins — a wrong reading then keeps an entity, never removes a young one."""
    if not isinstance(text, str):
        return None
    earliest = datetime(2020, 1, 1, tzinfo=timezone.utc).timestamp() * 1000
    latest = time.time() * 1000 + 86_400_000
    times = [int(token[:8], 36) for token in re.findall(r"\b[0-9a-z]{12,}\b", text)]
    times = [each for each in times if earliest <= each <= latest]
    return max(times) if times else None


def _platform_of(sweep: Sweep) -> str:
    if sweep.platform:
        return sweep.platform
    if is_registered():
        raise ValueError(f'Sweep "{sweep.label}" names no platform — every entry of src/data/sweeps.py says its app (platform="<app>")')
    return default_platform()


def sweep_test_data(apps: list[str] | None = None) -> None:
    """Removes the AQA-marked entities runs cut short left — only the apps of the run (every app when None), never an
    entity younger than SWEEP_MIN_AGE_MINUTES when its entry says when it was made. Says only what it removed or could
    not; nothing configured (SWEEPS empty) → does nothing."""
    from src.data.sweeps import SWEEPS

    sweeps = [sweep for sweep in SWEEPS if apps is None or _platform_of(sweep) in apps]
    if not sweeps:
        return
    with playwright() as pw:
        launch = LaunchOnDemand(pw)
        try:
            for platform in dict.fromkeys(_platform_of(sweep) for sweep in sweeps):
                api_base = url_of(platform, "api")
                if not api_base:
                    raise RuntimeError(f"{missing_url(platform, 'api')} — the sweep lists and deletes through the API")
                role = auth_config(platform).default_role
                headers = {} if role == "none" else api_headers(launch, Account(platform, role))
                api = pw.request.new_context(base_url=api_base.rstrip("/") + "/", extra_http_headers=headers, ignore_https_errors=True)
                try:
                    for sweep in (each for each in sweeps if _platform_of(each) == platform):
                        _sweep_one(api, sweep)
                finally:
                    api.dispose()
        finally:
            launch.close()


def _sweep_one(api: Any, sweep: Sweep) -> None:
    listed = api.get(sweep.list_path)
    try:
        entities = listed.json() if listed.ok else None
    except Exception:  # noqa: BLE001 — not JSON
        entities = None
    if not isinstance(entities, list):
        safe_logger.info(f"[sweep] {sweep.label}: could not list {sweep.list_path} (http {listed.status}) — skipped")
        return
    now = time.time() * 1000
    for entity in (each for each in entities if isinstance(each, dict) and sweep.is_leftover(each)):
        created = sweep.created_at(entity) if sweep.created_at else None
        if created is not None and now - created < SWEEP_MIN_AGE_MINUTES * 60_000:
            safe_logger.info(f"[sweep] kept {sweep.label}: {sweep.describe(entity)} — made {round((now - created) / 60_000)} min ago, a run may still use it")
            continue
        removed = api.delete(sweep.delete_path(entity))
        if removed.ok:
            safe_logger.info(f"[sweep] removed {sweep.label}: {sweep.describe(entity)}")
        else:
            safe_logger.info(f"[sweep] could not remove {sweep.label}: {sweep.describe(entity)} (http {removed.status})")
