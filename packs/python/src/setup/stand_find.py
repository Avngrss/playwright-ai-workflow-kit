"""The search behind `npm run stand:find` (scripts/agent/stand-find.mjs — its header is the manual), run as
`python -m src.setup.stand_find`: no test, no sweep, no report, so every account signs in exactly as the tests do
(./auth/: saved sessions, a refused sign-in never tried again). It takes the checked call from AQA_STAND_FIND, sends GET
requests only and writes what it found to the file the call names: the stand is never changed. Each request times out
as a page load does (15 s, src/reporting/projects.py).
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote

from src.reporting.projects import Timing
from src.reporting.readable_error import mask_secrets
from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import Account, auth_config, require_role
from src.setup.platforms import missing_url, url_of
from src.setup.runtime import LaunchOnDemand, playwright

FIRST_IDS = 5
Path_ = list[dict[str, Any]]  # [{"key": "lines", "each": true}, {"key": "sku", "each": false}]


def _first_line(error: BaseException) -> str:
    return mask_secrets((str(error) or type(error).__name__).split("\n")[0])


_MISSING = object()


def _field(value: Any, key: str) -> Any:
    """A field of a value — its own; a list's or a text's `length` too."""
    if isinstance(value, dict):
        return value.get(key, _MISSING)
    if key == "length" and isinstance(value, (list, str)):
        return len(value)
    if isinstance(value, (list, str)) and key.isdigit() and int(key) < len(value):
        return value[int(key)]
    return _MISSING


def values_at(value: Any, path: Path_) -> list[Any]:
    """Every value a path reaches: `[]` walks each entry of a list, so one path may reach many."""
    reached = [value]
    for step in path:
        found: list[Any] = []
        for current in reached:
            following = _field(current, step["key"])
            if step["each"]:
                found += following if isinstance(following, list) else []
            elif following is not _MISSING:
                found.append(following)
        reached = found
    return reached


def _as_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return "true" if value else "false"
    if value is None:
        return "null"
    if isinstance(value, (dict, list)):
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _as_number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str) and value.strip():
        try:
            return float(value)
        except ValueError:
            return None
    return None


def meets(actual: Any, condition: dict[str, Any]) -> bool:
    """`=` the same text, `~` contains it (any case), the others compare numbers."""
    op, value = condition["op"], condition["value"]
    if op == "=":
        return _as_text(actual) == value
    if op == "~":
        return value.lower() in _as_text(actual).lower()
    left, right = _as_number(actual), float(value)
    if left is None:
        return False
    return {">=": left >= right, "<=": left <= right, ">": left > right, "<": left < right}[op]


def _shared_list(paths: list[Path_]) -> Path_:
    """The longest start all paths share, cut back to its last list (`[]`) — empty when they share none."""
    if not paths:
        return []
    shared = len(paths[0])
    for path in paths[1:]:
        same = 0
        while same < min(shared, len(path)) and path[same] == paths[0][same]:
            same += 1
        shared = same
    lists = [index for index, step in enumerate(paths[0][:shared]) if step["each"]]
    return paths[0][: lists[-1] + 1] if lists else []


def items_of(answer: Any, conditions: list[dict[str, Any]]) -> tuple[list[Any], list[dict[str, Any]], bool]:
    """What the conditions are checked on, so all of them hold for the same item."""
    if isinstance(answer, list):
        return answer, conditions, False
    shared = _shared_list([condition["path"] for condition in conditions])
    if not shared:
        return [answer], conditions, True
    return values_at(answer, shared), [{**condition, "path": condition["path"][len(shared) :]} for condition in conditions], False


def _id_of(item: Any, index: int, whole: bool) -> str:
    if isinstance(item, (str, int, float)) and not isinstance(item, bool):
        return _as_text(item)
    for key in ("id", "name"):
        value = _field(item, key)
        if isinstance(value, (str, int, float)) and not isinstance(value, bool):
            return _as_text(value)
    return "the answer" if whole else f"#{index + 1}"


def _tenants_of(answer: Any, line: dict[str, Any]) -> list[dict[str, Any]]:
    entries = values_at(answer, line["list"]) if line["list"] else answer if isinstance(answer, list) else []
    found: dict[str, dict[str, Any]] = {}
    for entry in entries:
        ids = values_at(entry, line["id"])
        if not ids or ids[0] is None or isinstance(ids[0], (dict, list)):
            continue
        names = values_at(entry, line["name"]) if line.get("name") else []
        tenant_id = _as_text(ids[0])
        found[tenant_id] = {"id": tenant_id, **({"name": _as_text(names[0])} if names and names[0] is not None else {})}
    return list(found.values())


def _answer_of(api: Any, path: str) -> Any:
    response = api.get(path.lstrip("/"))
    if not response.ok:
        raise RuntimeError(f"GET {path} answered {response.status}")
    try:
        return response.json()
    except Exception:  # noqa: BLE001
        raise RuntimeError(f"GET {path} answered {response.status} with no JSON") from None


def _search_place(api: Any, call: dict[str, Any], account: str, tenant: dict[str, Any] | None = None) -> dict[str, Any]:
    path = call["path"].replace("{tenant}", quote(tenant["id"], safe="")) if tenant else call["path"]
    place: dict[str, Any] = {"account": account, **({"tenant": tenant} if tenant else {})}
    try:
        items, conditions, whole = items_of(_answer_of(api, path), call["conditions"])
        matching = [(item, index) for index, item in enumerate(items) if all(any(meets(value, c) for value in values_at(item, c["path"])) for c in conditions)]
        return {**place, "items": len(items), "matches": len(matching), "ids": [_id_of(item, index, whole) for item, index in matching[:FIRST_IDS]]}
    except Exception as error:  # noqa: BLE001 — a place that fails is reported, never fatal
        return {**place, "error": f"not searched — {_first_line(error)}"}


def _search_as(pw: Any, call: dict[str, Any], base: str, timeout_ms: float, browser: Callable[[], Any], role: str | None) -> list[dict[str, Any]]:
    account = role or "signed out"
    try:
        headers = api_headers(browser, require_role(Account(call["app"], role))) if role else {}
    except Exception as error:  # noqa: BLE001
        return [{"account": account, "error": f"not signed in — {_first_line(error)}"}]
    api = pw.request.new_context(base_url=base.rstrip("/") + "/", extra_http_headers=headers, ignore_https_errors=True, timeout=timeout_ms)
    try:
        tenants_line = call.get("tenants")
        if not tenants_line:
            return [_search_place(api, call, account)]
        try:
            listing = _answer_of(api, tenants_line["path"])
        except Exception as error:  # noqa: BLE001
            return [{"account": account, "error": f"tenants not listed — {_first_line(error)}"}]
        tenants = _tenants_of(listing, tenants_line)
        if not tenants:
            unnamed = not tenants_line["list"] and not isinstance(listing, list)
            hint = " (its answer is no list: the tenants: line names the list it holds, <list>[].id)" if unnamed else ""
            return [{"account": account, "error": f"no tenant — GET {tenants_line['path']} lists none for it{hint}"}]
        return [_search_place(api, call, account, tenant) for tenant in tenants]
    finally:
        api.dispose()


def search(call: dict[str, Any], timeout_ms: float) -> dict[str, Any]:
    base = url_of(call["app"], "api")
    if not base:
        return {"wrongCall": missing_url(call["app"], "api")}
    roles = auth_config(call["app"]).roles
    unknown = [account for account in call.get("accounts", []) if account not in roles]
    if unknown:
        known = ", ".join(roles) or "none, it is searched signed out"
        return {"wrongCall": f"{call['app']} has no account {', '.join(unknown)} — its accounts: {known} (specs/project-map.md §Auth)"}
    accounts: list[str | None] = list(call.get("accounts") or roles) or [None]
    with playwright() as pw:
        launch = LaunchOnDemand(pw)
        try:
            return {"places": [place for role in accounts for place in _search_as(pw, call, base, timeout_ms, launch, role)]}
        finally:
            launch.close()


def main() -> None:
    raw = os.environ.get("AQA_STAND_FIND")
    if not raw:
        raise SystemExit("Run it as npm run stand:find (scripts/agent/stand-find.mjs) — AQA_STAND_FIND names the search")
    call = json.loads(raw)
    try:
        findings = search(call, Timing().navigation_ms)
    except Exception as error:  # noqa: BLE001
        findings = {"failed": _first_line(error)}
    Path(call["result"]).write_text(json.dumps(findings, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    from src.setup.browsers_path import prefer_os_cache_over_sandbox
    from src.setup.network import skip_ipv6_lookup_when_asked

    prefer_os_cache_over_sandbox()
    skip_ipv6_lookup_when_asked()
    main()
