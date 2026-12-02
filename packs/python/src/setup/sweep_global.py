"""Puts back what runs cut short left, at the start and at the end of every pytest session (the plugin calls it on the
controller, never on an xdist worker), so a crash or a stand timeout in a teardown never leaves the shared account full
of test data or changed: first the undos the journal still holds (undo_journal.py), then the AQA-marked entities of
src/data/sweeps.py. Only the apps the run covers are swept, and what a parallel run may still be using is kept. A
failed sweep is reported, not fatal: smoke decides whether the stand is alive. It also takes .env's secrets out of
every trace and report file left on disk (secret_scrub.py), and releases a sign-in lock whose worker died while
signing in, naming the test that held it (auth/state.py).

    npm run data:sweep                         every app
    npm run data:sweep -- --project="*:crm"    one app (`--aqa-project=` too)
"""

from __future__ import annotations

import sys

from src.logging.safe_logger import safe_logger
from src.reporting.secret_scrub import scrub_folders
from src.setup.auth.state import release_left_locks
from src.setup.map_block import ROOT
from src.setup.sweep import sweep_test_data
from src.setup.undo_journal import replay_undos, run_id

SCRUBBED = ["test-results", "reports/allure/results"]


def apps_of_run(projects: list[str]) -> list[str] | None:
    """The apps a run covers, from its projects (`ui:crm`, `*:crm`); None (every app) when none is named or one leaves
    its app open (`ui*`)."""
    named = [each.strip() for project in projects for each in project.split(",") if each.strip()]
    if not named:
        return None
    apps = [project.split(":", 1)[1] if ":" in project else "" for project in named]
    return None if any(not app or "*" in app or "?" in app for app in apps) else list(dict.fromkeys(apps))


def sweep_around(apps: list[str] | None = None, ending: bool = False) -> None:
    """One sweep: at a session's start (`ending` False) or its end — then this run's own undos are put back whatever
    their age, its tests being over."""
    scrub_folders(ROOT, SCRUBBED)
    for lock in release_left_locks():
        safe_logger.info(f"[locks] released {lock} — its worker ended while signing in (killed or out of time)")
    own = run_id()
    try:
        replay_undos(apps, own if ending else None)
    except Exception as error:  # noqa: BLE001 — reported, never fatal
        safe_logger.info(f"[sweep] undos could not be put back — {str(error).splitlines()[0] if str(error) else error!r}; the run goes on")
    try:
        sweep_test_data(apps)
    except Exception as error:  # noqa: BLE001
        safe_logger.info(f"[sweep] test data could not be cleaned — {str(error).splitlines()[0] if str(error) else error!r}; the run goes on")


def _projects_in(argv: list[str]) -> list[str]:
    found = []
    for index, arg in enumerate(argv):
        for name in ("--project", "--aqa-project"):
            if arg.startswith(f"{name}="):
                found.append(arg[len(name) + 1 :])
            elif arg == name and index + 1 < len(argv):
                found.append(argv[index + 1])
    return found


if __name__ == "__main__":
    from src.setup.browsers_path import prefer_os_cache_over_sandbox
    from src.setup.network import skip_ipv6_lookup_when_asked

    prefer_os_cache_over_sandbox()
    skip_ipv6_lookup_when_asked()
    sweep_around(apps_of_run(_projects_in(sys.argv[1:])), ending=True)
