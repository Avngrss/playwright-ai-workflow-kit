"""The undo journal: what each test created or changed on the stand, written down before the test goes on
(`cleanup.undo`, src/fixtures/data.py), so a run cut short is put back by the next run's sweep — any app, any entity,
nested or not, with no list of entity types.

The journal lives in state/undo-journal/ of the machine that ran (git-ignored): one file per worker,
`<run>.<pid>.jsonl`, in the same lines as the TypeScript pack's (undo_ledger.py). The CI templates do not keep state/
between jobs: a CI job cut short is put back only by the marker sweep (src/data/sweeps.py), unless the project caches
that folder.
"""

from __future__ import annotations

import json
import os
import random
import string
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from src.logging.safe_logger import safe_logger
from src.reporting.secret_scrub import SECRET_NAME
from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import Account, auth_config
from src.setup.auth.state import pid_running
from src.setup.map_block import ROOT
from src.setup.platforms import env, missing_url, url_of
from src.setup.runtime import LaunchOnDemand, playwright
from src.setup.undo_ledger import UNDO_MAX_AGE_HOURS, UNDO_MAX_ATTEMPTS, give_up_after, read_ledger, stale_unsent

# An undo younger than this is kept: a parallel run (another checkout, another CI job) may still need it.
UNDO_MIN_AGE_MINUTES = 30
JOURNAL = ROOT / "state" / "undo-journal"
SEND_TIMEOUT_MS = 10_000


@dataclass(frozen=True)
class UndoRequest:
    """The request that puts back what a test created or changed: its client builds it beside the change
    (`addresses.create_undo(id)`, `profiles.update_undo(id, before)`), so the test never writes a path. `path` is
    relative to the app's API address, like the client's own paths; `data` the body a PUT or PATCH puts back; `label`
    what it puts back, for the log and the report ("address AQA 9k2…")."""

    method: str
    path: str
    label: str
    data: Any = None


def _base36(number: int) -> str:
    digits = string.digits + string.ascii_lowercase
    out = ""
    while True:
        number, rest = divmod(number, 36)
        out = digits[rest] + out
        if not number:
            return out


def now_ms() -> int:
    return int(time.time() * 1000)


def run_id() -> str:
    """This run's id: the runner or the run's first session sets it, so its workers write under one name."""
    return os.environ.setdefault("AQA_RUN_ID", f"{_base36(now_ms())}-{os.getpid()}")


def _file_of() -> Path:
    """One file per worker: its lines are never written by two processes at once."""
    return JOURNAL / f"{run_id()}.{os.getpid()}.jsonl"


def _dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _secrets() -> list[tuple[str, str]]:
    found = [(name, value) for name, value in env().items() if SECRET_NAME.search(name) and len(value) >= 4]
    return sorted(found, key=lambda pair: len(pair[1]), reverse=True)


def hide_secrets(line: str) -> str:
    """A secret of .env is kept on disk by its name (`${APP_TOKEN}`) and read back from .env when the undo is sent."""
    for name, value in _secrets():
        line = line.replace(json.dumps(value, ensure_ascii=False)[1:-1], f"${{{name}}}")
    return line


def show_secrets(line: str) -> str:
    values = env()
    for name, value in values.items():
        if SECRET_NAME.search(name):
            line = line.replace(f"${{{name}}}", json.dumps(value, ensure_ascii=False)[1:-1])
    return line


def open_undo(undo: UndoRequest, platform: str, role: str, test: str) -> dict[str, Any]:
    """Writes the undo down before the test goes on: a run cut short after this line still has it."""
    entry = {
        "method": undo.method.upper(),
        "path": undo.path,
        **({"data": undo.data} if undo.data is not None else {}),
        "label": undo.label,
        "platform": platform,
        "role": role,
        "test": test,
        "id": _base36(now_ms()) + "".join(random.choices(string.digits + string.ascii_lowercase, k=6)),
        "at": now_ms(),
        "run": run_id(),
    }
    JOURNAL.mkdir(parents=True, exist_ok=True)
    with _file_of().open("a", encoding="utf-8", newline="\n") as journal:
        journal.write(hide_secrets(_dumps({"open": entry})) + "\n")
    return entry


def _note(file: Path, record: dict[str, str]) -> None:
    with file.open("a", encoding="utf-8", newline="\n") as journal:
        journal.write(_dumps(record) + "\n")


def close_undo(entry: dict[str, Any], file: Path | None = None) -> None:
    """Strikes the undo out once it is done: its file then says the entity is back as it was."""
    _note(file or _file_of(), {"done": entry["id"]})


def put_back(status: int) -> bool:
    """A status that says the entity is back: a success, or a 404 — already gone."""
    return status < 300 or status == 404


def send_undo(entry: dict[str, Any], launch: LaunchOnDemand | Any, timeout_ms: float) -> int:
    """Sends one undo as its role, signed in the way the tests are, and answers its status."""
    api_base = url_of(entry["platform"], "api")
    if not api_base:
        raise RuntimeError(missing_url(entry["platform"], "api"))
    headers = {} if entry["role"] == "none" else api_headers(launch, Account(entry["platform"], entry["role"]))
    with playwright() as pw:
        api = pw.request.new_context(base_url=api_base.rstrip("/") + "/", extra_http_headers=headers, ignore_https_errors=True)
        try:
            data = entry.get("data")
            return api.fetch(entry["path"], method=entry["method"], data=data, timeout=max(1.0, timeout_ms)).status
        finally:
            api.dispose()


def undo_role(platform: str, role: str) -> str:
    """The role an undo is sent as: the one asked for, or the app's default role."""
    return role or auth_config(platform).default_role


def _open_entries(file: Path) -> list[dict[str, Any]]:
    return read_ledger(file.read_text(encoding="utf-8"), lambda line: json.loads(show_secrets(line)))


def _pid_of(name: str) -> int | None:
    try:
        return int(name.split(".")[-2])
    except (IndexError, ValueError):
        return None


def _running(pid: int | None) -> bool:
    """A process still running, not this one: its run may still need its undos, whatever their age."""
    return pid is not None and pid != os.getpid() and pid_running(pid)


def replay_undos(apps: list[str] | None = None, own_run: str | None = None) -> None:
    """Puts back what runs cut short left — removed, or changed back — from every undo the journal still holds. Only the
    apps of this run (`apps`, every app when None). An undo of a run still going, or younger than UNDO_MIN_AGE_MINUTES,
    is kept, unless it is the run that is ending (`own_run`): its tests are over. Newest first, as a test's own teardown
    runs them; an app whose sign-in fails is left for the next run, never retried here. An undo answering no put-back
    status is tried again by later sweeps, at most UNDO_MAX_ATTEMPTS times in all; then — or on a failure once older
    than UNDO_MAX_AGE_HOURS — it is given up and said once in the log. A PUT or PATCH older than UNDO_MAX_AGE_HOURS is
    given up unsent: its body would undo later changes."""
    files = sorted(JOURNAL.glob("*.jsonl")) if JOURNAL.is_dir() else []
    if not files:
        return
    now = now_ms()
    due = []
    for file in files:
        pid = _pid_of(file.name)
        for still in _open_entries(file):
            entry = still["entry"]
            if apps is not None and entry.get("platform") not in apps:
                continue
            if entry.get("run") == own_run or (not _running(pid) and now - entry["at"] >= UNDO_MIN_AGE_MINUTES * 60_000):
                due.append({**still, "file": file})
    if due:
        with playwright() as pw:
            launch = LaunchOnDemand(pw)
            try:
                _send_due(due, launch, now)
            finally:
                launch.close()
    # A file whose undos are all put back or given up has nothing left to say.
    for file in files:
        if file.is_file() and not _running(_pid_of(file.name)) and not _open_entries(file):
            file.unlink(missing_ok=True)


def _send_due(due: list[dict[str, Any]], launch: LaunchOnDemand, now: int) -> None:
    # A role that could not sign in, or an app that did not answer, is not asked again in this sweep.
    unreachable: set[str] = set()

    def give_up(entry: dict[str, Any], file: Path, why: str) -> None:
        _note(file, {"gaveUp": entry["id"]})
        safe_logger.info(f"[sweep] gave up putting back {entry['label']} ({entry['test']}): {why} — check it on the stand by hand")

    for item in sorted(due, key=lambda each: each["entry"]["at"], reverse=True):
        entry, file, tried = item["entry"], item["file"], item["attempts"]
        if stale_unsent(entry, now):
            give_up(entry, file, f"a {entry['method']} older than {UNDO_MAX_AGE_HOURS} h is not sent")
            continue
        who = f"{entry['platform']}:{entry['role']}"
        if who in unreachable:
            continue
        problem = None
        try:
            status = send_undo(entry, launch, SEND_TIMEOUT_MS)
            if not put_back(status):
                problem = f"answered {status}"
                tried += 1
                _note(file, {"attempt": entry["id"]})
        except Exception as error:  # noqa: BLE001 — the app or the sign-in failed, not the undo: no attempt counted, only the age
            problem = str(error).split("\n")[0]
            unreachable.add(who)
        if problem and give_up_after(tried, entry["at"], now):
            give_up(entry, file, f"{problem} ({tried} sweeps)" if tried >= UNDO_MAX_ATTEMPTS else f"{problem}, older than {UNDO_MAX_AGE_HOURS} h")
            continue
        if problem:
            safe_logger.info(f"[sweep] could not put back {entry['label']} ({entry['test']}): {problem}")
            continue
        close_undo(entry, file)
        safe_logger.info(f"[sweep] put back {entry['label']} ({entry['test']})")
