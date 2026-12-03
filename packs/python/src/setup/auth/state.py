"""What the login code keeps between tests, workers and runs — all in the project's state/ (gitignored), per app and
role, named after the host they belong to (another stand → a fresh sign-in):

    <app>.<role>.<host>.session.json  a signed-in browser session
    <app>.<role>.<host>.api.json      API headers reused by every worker until they expire
    <app>.<role>.<host>.refresh.json  the latest refresh token (api: refresh-token)
    <app>.<role>.<host>.failed.json   a refused sign-in: never tried again with the same login and password
    <app>.<role>.<host>.<name>.lock   one worker signs in at a time; the others wait and reuse its result
                                      (the lock names the worker's process and the test it signs in for)

The same files and names as the TypeScript pack's state.ts. The lock is a file made only when absent (O_EXCL), as
there: it names its holder, so a lock a killed worker left is released and named by the next run's sweep.
"""

from __future__ import annotations

import ctypes
import hashlib
import json
import os
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypeVar
from urllib.parse import urlsplit

from src.setup.auth.auth_config import Account, auth_config, env_names, for_account, resolve, who
from src.setup.map_block import ROOT
from src.setup.platforms import env

STATE_DIR = ROOT / "state"
# Both under a sign-in's 90 s budget, so a lock left by a killed run says so.
LOCK_WAIT_S = 80
LOCK_STALE_S = 60
T = TypeVar("T")


def _host(platform: str) -> str:
    """The host the files are named after: the app's, or — without a web UI — the API's or the identity provider's."""
    config = auth_config(platform)
    for candidate in (None if config.ui.mode == "none" else config.ui.start, config.api.token_url, config.api.login_url):
        if not candidate:
            continue
        try:
            host = urlsplit(resolve(candidate)).hostname
        except ValueError:
            continue  # not a full URL yet (a missing .env value is reported where it is used)
        if host:
            return host
    return "local"


def state_file(account: Account, kind: str) -> Path:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    return STATE_DIR / f"{account.platform}.{account.role}.{_host(account.platform)}.{kind}.json"


def read_state(account: Account, kind: str) -> Any:
    try:
        return json.loads(state_file(account, kind).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_state(account: Account, kind: str, value: Any) -> None:
    state_file(account, kind).write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")


def forget_state(account: Account, kind: str) -> None:
    state_file(account, kind).unlink(missing_ok=True)


def _credentials_hash(account: Account) -> str:
    """The account's login, password and other secrets as .env holds them now — hashed, never stored."""
    config = auth_config(account.platform)
    templates = [config.ui.login, config.ui.password, config.api.key or "", *(v for _, v in config.api.token_fields), *(v for _, v in config.api.login_body)]
    names = sorted({name for template in templates for name in env_names(for_account(template, account), account.role)})
    values = env()
    return hashlib.sha256("\n".join(f"{name}={values.get(name, '')}" for name in names).encode()).hexdigest()


def _relative(file: Path) -> str:
    try:
        return os.path.relpath(file)
    except ValueError:
        return str(file)


def throw_if_paused(account: Account) -> None:
    """Stops before a sign-in that would repeat a refused one: repeated wrong passwords lock accounts, so the same login
    and password are never tried again — no timer, however long — until .env holds other ones or the file is deleted."""
    file = state_file(account, "failed")
    if not file.is_file():
        return
    text = file.read_text(encoding="utf-8")
    try:
        refusal = json.loads(text)
    except ValueError:
        refusal = {"message": text}  # written before refusals named their credentials
    if not isinstance(refusal, dict):
        refusal = {"message": text}
    if refusal.get("credentials") == _credentials_hash(account):
        raise RuntimeError(
            f"{refusal.get('message')} (not tried again with the same login and password — repeated wrong passwords lock the account. "
            f"Change them in .env; or, once they work in a browser by hand, delete {_relative(file)})"
        )
    if refusal.get("credentials") is None:
        raise RuntimeError(
            f"{refusal.get('message')} (not tried again — repeated wrong passwords lock the account. Once the login works in a browser by hand, delete {_relative(file)})"
        )


def mark_refused(account: Account, message: str) -> None:
    write_state(account, "failed", {"message": message, "credentials": _credentials_hash(account)})


def clear_refused(account: Account) -> None:
    forget_state(account, "failed")


def _holder_now() -> dict[str, Any]:
    """Who holds a sign-in lock: the worker's process and the test it signs in for."""
    running = os.environ.get("PYTEST_CURRENT_TEST")
    holder: dict[str, Any] = {"pid": os.getpid()}
    if running:
        holder["test"] = running.rsplit(" (", 1)[0].replace("::", " › ")
    return holder


def pid_running(pid: Any) -> bool:
    """A process still running (as any user). Windows has no signal 0: os.kill(pid, 0) there would send Ctrl+C."""
    if not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == "nt":
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ctypes.get_last_error() == 5  # access denied: running, as another user
        try:
            code = ctypes.c_ulong()
            return bool(kernel32.GetExitCodeProcess(handle, ctypes.byref(code))) and code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def with_lock(account: Account, name: str, work: Callable[[], T]) -> T:
    """Runs `work` holding the account's `name` lock, so parallel workers sign in once instead of once each: the
    others wait, then find the session or the refusal the first one left. A lock older than a minute belongs to a
    worker that died and is taken over."""
    file = state_file(account, f"{name}.lock").with_suffix("")
    deadline = time.monotonic() + LOCK_WAIT_S
    while True:
        try:
            descriptor = os.open(file, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            try:
                age = time.time() - file.stat().st_mtime
            except OSError:
                age = 0
            if age > LOCK_STALE_S:
                file.unlink(missing_ok=True)
            elif time.monotonic() > deadline:
                raise TimeoutError(f"Waited {LOCK_WAIT_S} s for another worker to sign in {who(account).lower()} — remove {_relative(file)} if no run is going on") from None
            else:
                time.sleep(0.3)
            continue
        with os.fdopen(descriptor, "w", encoding="utf-8") as lock:
            lock.write(json.dumps(_holder_now()))
        break
    try:
        return work()
    finally:
        file.unlink(missing_ok=True)


def release_left_locks() -> list[str]:
    """Sign-in locks left behind by a worker killed or out of time while signing in — removed before and after every
    run (src/setup/sweep_global.py) and named with the test that held them; a lock a running process holds stays."""
    if not STATE_DIR.is_dir():
        return []
    released = []
    for file in sorted(STATE_DIR.glob("*.lock")):
        try:
            text = file.read_text(encoding="utf-8")
            holder = json.loads(text) if text else {}
            pid = holder.get("pid")
            gone = not pid_running(pid) if pid is not None else time.time() - file.stat().st_mtime > LOCK_STALE_S
            if not gone:
                continue
            file.unlink(missing_ok=True)
            held = f'"{holder["test"]}"' if holder.get("test") else "a test the lock does not name"
            released.append(f"state/{file.name} — held by {held}")
        except (OSError, ValueError):
            continue  # released by its holder meanwhile
    return released
