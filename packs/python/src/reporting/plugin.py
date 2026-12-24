"""The kit's pytest plugin (registered by the root conftest.py): its markers, its projects and selection, retries,
locks and the test's deadline, and the run summary every run writes (scripts/pack/contracts.md §Run summary).

    pytest -m "regression and not flaky"              tags as markers (`@cross-browser` → cross_browser)
    pytest --aqa-tags="@smoke|Checkout"               a regex on a test's tags and title, as Playwright's --grep
    pytest --aqa-exclude="@flaky|@wip"                the same, leaving the matching tests out
    pytest --aqa-project="ui*" --aqa-project=e2e:shop the kit's projects (src/reporting/projects.py), globs
    pytest --aqa-at=tests/ui/…/cart_ui_test.py:12     the test written at that line
    pytest --aqa-feature=wishlist                     the feature folder's tests (tests/<api|ui>/<app>/<area>/<feature>/)
    pytest --aqa-retries=0                            every test's retries (else: smoke 0, e2e 1, the rest 2 in CI, 1 here)
    pytest --aqa-dead-apps=shop                       the apps whose stand smoke failed: their tests are not run
    pytest --aqa-last-failed                          the last run's failures (pytest's cache) that are tests here now; none: nothing
    pytest --aqa-shuffle=<seed>                       the files in a random order, and the tests in each (a serial describe kept whole)
    pytest --update-snapshots[=changed|all|missing|none]  what a screenshot checkpoint writes (src/reporting/visual.py)

Give them with `=`: pytest reads a separate argument starting with @ as a file of arguments. `npm run test*` passes
them (scripts/pack/python/run.mjs); a direct pytest run works too and writes the same summary.

Projects: each test runs once per project it belongs to — the plugin parametrizes it (`test_x[ui:shop]`) and gives the
project's browser, phone and address to pytest-playwright's fixtures (src/fixtures/base.py). Retries are
pytest-rerunfailures' (a `flaky(reruns=n)` marker per test). A test's `lock=` (and its describe's) puts the tests
sharing a lock in one xdist group, so they never run at once; a serial describe is one group, and its tests after a
failure are skipped.

Around each session (on the controller, never on an xdist worker): the sweep — the undo journal, the AQA-marked
leftovers, secrets out of the files left on disk, sign-in locks a killed worker left (src/setup/sweep_global.py). Around
each test: the facts its fixtures note (src/reporting/notes.py) feed its failure's text and cause — a known bug of
specs/known-bugs.md (grey while it fails at its step), the page at the failure, the app's messages, a new tab, a shared
session that ended, background errors; an undo that failed makes it a leftover; its output folder (trace, screenshots)
loses every secret after its teardown. At the session's end: the run summary, each failed test's readable line above
its traceback in the terminal, and the Allure results rewritten as the report shows them (allure_post.py).
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import re
import subprocess
from datetime import datetime, timezone
from inspect import getsourcelines
from pathlib import Path
from typing import Any

import pytest

from src.reporting import projects, tags
from src.reporting.allure_post import ReadableFirst, rewrite_results
from src.reporting.failure_cause import FailureFacts, explain_failure
from src.reporting.notes import attach_artifact, first_note, keep_report, notes_of, reset
from src.setup.known_bugs import remember_fixed
from src.reporting.product_change import contract_finding, error_context, open_dialog, plan_of, reworded_in_product, screen_finding
from src.reporting.readable_error import headline, mask_secrets, missed_locator, readable_message
from src.reporting.report_tree import report_labels
from src.reporting.tms import url_of
from src.reporting.run_summary import after_second_pass, hold_to_product, rendered, run_summary, summary_results
from src.reporting.what_changed import what_changed_of
from src.reporting.steps import TestTimeout, begin, current, end, restore_timeouts
from src.reporting.visual import MODES as SNAPSHOT_MODES

MARKERS = {
    "aqa_test": "aqa_test(title, tags, cases, locks, declared): the kit's @test",
    "aqa_describe": "aqa_describe(title, tags, locks, mode): the kit's @describe / describe_tags",
    "aqa_use": "aqa_use(role, session): the kit's @use",
    "aqa_apps": "aqa_apps(predicate): the apps a check of the smoke is declared for",
    "allure_label": "allure_label(value, label_type): an Allure label (allure-pytest's own when installed)",
    "xdist_group": "xdist_group(name): the tests sharing a lock run in one worker (pytest-xdist's own when installed)",
}
HOME = Path(__file__).resolve().parents[2]
PLUGIN = Path(__file__).resolve()
DEAD = "not run: its app's stand smoke failed"
SERIAL = "not run: an earlier test of its serial describe failed"
NODE_LABEL = "aqa-node"
CASE_ID = re.compile(r"^((?:[A-Z][A-Z0-9]*-[A-Z]*|(?!S\d)[A-Z]+)\d+) · ")
SKIP_TEXT = re.compile(r"^Skipped:\s*")

# ── Options and markers ───────────────────────────────────────────────────────────────────────────────


def pytest_addoption(parser: pytest.Parser) -> None:
    group = parser.getgroup("aqa", "the kit's selection")
    group.addoption("--aqa-tags", action="append", default=[], help="run only the tests whose tags or title match this regex")
    group.addoption("--aqa-exclude", action="append", default=[], help="leave out the tests whose tags or title match this regex")
    group.addoption("--aqa-project", action="append", default=[], help="run only these projects (globs: ui*, ui:shop, *:shop)")
    group.addoption("--aqa-at", action="append", default=[], help="run only the test written at <file>:<line>")
    group.addoption("--aqa-feature", default=None, help="run only the feature folder's tests (tests/<api|ui>/<app>/<area>/<feature>/)")
    group.addoption("--aqa-dead-apps", default="", help="apps whose stand smoke failed (comma-separated): their tests are not run")
    group.addoption("--aqa-last-failed", action="store_true", default=False, help="run only the last run's failures that are tests here now (none: nothing)")
    group.addoption("--aqa-retries", type=int, default=None, help="every test's retries (default: per project)")
    group.addoption("--aqa-shuffle", default=None, help="run the files in a random order, and the tests in each, from this seed (the same seed, the same order)")
    group.addoption(
        "--update-snapshots",
        nargs="?",
        const="changed",
        default=None,
        choices=SNAPSHOT_MODES,
        help="what a screenshot checkpoint writes: changed (the flag alone) / all — the approval run; missing (default here); none (default in CI)",
    )


def snapshot_mode(config: pytest.Config) -> str:
    chosen = config.getoption("update_snapshots", None)
    return str(chosen) if chosen else ("none" if os.environ.get("CI") else "missing")


def _controller(config: pytest.Config) -> bool:
    """The process that runs the session (an xdist worker never), and runs something (a listing runs nothing)."""
    return not hasattr(config, "workerinput") and not config.option.collectonly


def pytest_configure(config: pytest.Config) -> None:
    registered = {line.split(":")[0].split("(")[0].strip() for line in config.getini("markers")}
    for name, text in MARKERS.items():
        if name not in registered:
            config.addinivalue_line("markers", text)
    tags.bind(config)
    _projects_instead_of_browsers(config)
    # The controller writes the summary; a listing (--collect-only) runs nothing and keeps it.
    if _controller(config):
        from src.setup.undo_journal import run_id

        run_id()  # the run's name, before xdist starts its workers: they write their undos under it
        config.pluginmanager.register(RunSummary(), "aqa-run-summary")
    if not config.pluginmanager.has_plugin("aqa-serial"):
        config.pluginmanager.register(SerialDescribes(), "aqa-serial")


def _sweep(config: pytest.Config, ending: bool) -> None:
    from src.setup.sweep_global import apps_of_run, sweep_around

    sweep_around(apps_of_run(list(config.getoption("aqa_project") or [])), ending=ending)


@pytest.hookimpl(tryfirst=True)
def pytest_sessionstart(session: pytest.Session) -> None:
    if _controller(session.config):
        _sweep(session.config, ending=False)


@pytest.hookimpl(trylast=True)
def pytest_sessionfinish(session: pytest.Session) -> None:
    if _controller(session.config):
        _sweep(session.config, ending=True)


def output_folder(node: Any, root: str) -> str:
    """A test's trace and screenshot folder under `root` (test-results/): `<spec>-<test>-<project>`, short enough for
    Windows' 260-character paths; a retry gets its own."""
    project = getattr(getattr(node, "callspec", None), "params", {}).get("aqa_project") or ""
    name = re.sub(r"[^a-z0-9]+", "-", f"{Path(str(node.path)).stem.removesuffix('_test')}-{getattr(node, 'originalname', node.name)}-{project}".lower()).strip("-")
    if len(name) > 60:
        name = f"{name[:52]}-{hashlib.sha256(node.nodeid.encode()).hexdigest()[:7]}"
    retry = getattr(node, "execution_count", 1) - 1
    return str(Path(root).absolute() / (f"{name}-retry{retry}" if retry > 0 else name))


def _projects_instead_of_browsers(config: pytest.Config) -> None:
    """pytest-playwright parametrizes every page test by its --browser list (`test_x[chromium]`); here the project names
    the browser (src/fixtures/base.py `browser_name`), so its parametrization is turned off."""
    for hook in config.pluginmanager.hook.pytest_generate_tests.get_hookimpls():
        if getattr(hook.plugin, "__name__", "") == "pytest_playwright.pytest_playwright":
            setattr(hook, "function", lambda metafunc: None)  # noqa: B010 — pluggy's HookImpl keeps it as a plain attribute


@pytest.fixture(scope="session", autouse=True)
def aqa_project() -> str | None:
    """The project a test runs in (`ui:shop`); parametrized per test by pytest_generate_tests, None outside the projects."""
    return None


def _rel(path: Any) -> str:
    try:
        return Path(str(path)).resolve().relative_to(HOME).as_posix()
    except ValueError:
        return Path(str(path)).as_posix()


def _tags_of(node: Any) -> list[str]:
    found = [tag for mark in node.iter_markers("aqa_describe") for tag in mark.kwargs.get("tags", [])]
    own = node.get_closest_marker("aqa_test")
    return [*found, *(own.kwargs.get("tags", []) if own else [])]


def pytest_generate_tests(metafunc: pytest.Metafunc) -> None:
    names = projects.projects_of(_rel(metafunc.definition.path), _tags_of(metafunc.definition))
    declared = list(metafunc.definition.iter_markers("aqa_apps"))
    for mark in declared:
        names = [name for name in names if mark.args[0](projects.app_of(name))]
    if names:
        metafunc.parametrize("aqa_project", names, ids=names, scope="session")
    elif declared:
        # A smoke check no app declares: listed nowhere (deselected).
        metafunc.parametrize("aqa_project", ["none"], ids=["none"], scope="session")


def project_of(item: pytest.Item) -> str | None:
    callspec = getattr(item, "callspec", None)
    value = callspec.params.get("aqa_project") if callspec else None
    return value if isinstance(value, str) else None


def _title_of(item: pytest.Item) -> str:
    own = item.get_closest_marker("aqa_test")
    return str(own.kwargs.get("title", item.name)) if own else item.name


# ── Selection, retries, locks ─────────────────────────────────────────────────────────────────────────


def tags_and_title(item: pytest.Item) -> str:
    """A test's tags and title in one text, as the selection reads them."""
    return " ".join([*_tags_of(item), _title_of(item)])


def span_of(item: pytest.Item) -> tuple[int, int]:
    """The test's lines: its first decorator's to the last of its body (what the test list reads)."""
    start = (item.location[1] or 0) + 1
    try:
        lines, first = getsourcelines(item.function)  # type: ignore[attr-defined]
        return start, first + len(lines) - 1
    except (OSError, TypeError, AttributeError):
        return start, start


def _at(item: pytest.Item, locations: list[tuple[str, int]]) -> bool:
    file = _rel(item.path)
    start, last = span_of(item)
    return any(file == where and start <= line <= last for where, line in locations)


@pytest.hookimpl(tryfirst=True)
def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    wanted = [re.compile(each) for each in config.getoption("aqa_tags") or []]
    unwanted = [re.compile(each) for each in config.getoption("aqa_exclude") or []]
    chosen: list[str] = config.getoption("aqa_project") or []
    feature = config.getoption("aqa_feature")
    locations = []
    for each in config.getoption("aqa_at") or []:
        file, _, line = each.rpartition(":")
        locations.append((_rel(Path(file).resolve()), int(line)) if file and line.isdigit() else (_rel(Path(each).resolve()), 0))

    def keep(item: pytest.Item) -> bool:
        project = project_of(item)
        if project == "none":
            return False
        if chosen and not (project and projects.matches(project, chosen)):
            return False
        if feature and not re.match(rf"^tests/(?:api|ui)/[^/]+/[^/]+/{re.escape(feature)}/", _rel(item.path)):
            return False
        if locations and not _at(item, locations):
            return False
        text = tags_and_title(item)
        return (not wanted or any(each.search(text) for each in wanted)) and not any(each.search(text) for each in unwanted)

    kept = [item for item in items if keep(item)]
    if config.getoption("aqa_last_failed"):
        # pytest's own --lf runs every test when none of its ids is collected (a test renamed, a project's id changed).
        failures = last_failures(config)
        kept = [item for item in kept if item.nodeid in failures]
        terminal = config.pluginmanager.get_plugin("terminalreporter")
        if not kept and terminal is not None:
            terminal.write_line("None of the last run's failures is a test here now — nothing to rerun")
    if len(kept) != len(items):
        config.hook.pytest_deselected(items=[item for item in items if item not in kept])
        items[:] = kept
    seed = config.getoption("aqa_shuffle")
    if seed:
        items[:] = shuffled(items, str(seed))

    dead = {app for app in str(config.getoption("aqa_dead_apps") or "").split(",") if app}
    retries = config.getoption("aqa_retries")
    reruns = config.pluginmanager.hasplugin("rerunfailures")
    for item in items:
        project = project_of(item)
        # The Allure result's key back to this test (src/reporting/allure_post.py rewrites the result, then drops it).
        item.add_marker(pytest.mark.allure_label(item.nodeid, label_type=NODE_LABEL))
        if dead and project and projects.kind_of(project) != "smoke" and projects.app_of(project) in dead:
            item.add_marker(pytest.mark.skip(reason=DEAD))
        if reruns:
            # Retries the run names (--retries N) take any failure; the default ones only the stand's errors
            # (causes.json retryOn, as playwright.config.ts has them).
            if retries is not None:
                item.add_marker(pytest.mark.flaky(reruns=retries), append=False)
            else:
                item.add_marker(pytest.mark.flaky(reruns=projects.retries_of(project), only_rerun=projects.STAND_ERRORS), append=False)
    _group_by_locks(items)


def shuffled(items: list[pytest.Item], seed: str) -> list[pytest.Item]:
    """--aqa-shuffle: the files in a random order and the tests of each file too, as Playwright's --shuffle does — a
    serial describe's tests stay together and in their order. The same seed gives the same order (every xdist worker
    collects the same list)."""
    order = random.Random(seed)
    files: dict[str, list[pytest.Item]] = {}
    for item in items:
        files.setdefault(str(item.path), []).append(item)
    names = list(files)
    order.shuffle(names)
    out: list[pytest.Item] = []
    for name in names:
        blocks: dict[str, list[pytest.Item]] = {}
        for item in files[name]:
            blocks.setdefault(f"serial:{_serial_class(item)}" if _serial_class(item) else item.nodeid, []).append(item)
        keys = list(blocks)
        order.shuffle(keys)
        out.extend(item for key in keys for item in blocks[key])
    return out


def _answer_times(notes: list[Any]) -> dict[str, list[int]]:
    """The page fixture's "answer-times" notes as one map: a request (its ids folded) → its answers' times in ms."""
    times: dict[str, list[int]] = {}
    for each in notes:
        try:
            found = json.loads(str(each))
        except ValueError:
            continue
        for where, values in (found.items() if isinstance(found, dict) else []):
            times.setdefault(str(where), []).extend(int(value) for value in values if isinstance(value, (int, float)))
    return times


def last_failures(config: pytest.Config) -> set[str]:
    """The tests the last run failed: pytest's cache (cache/lastfailed), read from its file when the cache plugin is off."""
    cache = getattr(config, "cache", None)
    found: Any = cache.get("cache/lastfailed", None) if cache is not None else None
    if found is None:
        try:
            found = json.loads((Path(str(config.rootpath)) / ".pytest_cache" / "v" / "cache" / "lastfailed").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            found = {}
    return {key for key in found if "::" in key} if isinstance(found, dict) else set()


def _group_by_locks(items: list[pytest.Item]) -> None:
    """Tests sharing a lock (their own `lock=` and their describes') — and a serial describe's tests — go to one xdist
    group: union-find over the locks, so a test holding two locks joins both groups into one."""
    parent: dict[str, str] = {}

    def find(key: str) -> str:
        while parent.setdefault(key, key) != key:
            key = parent[key]
        return key

    held: list[tuple[pytest.Item, list[str]]] = []
    for item in items:
        locks = [f"lock:{lock}" for lock in _locks_of(item)]
        serial = _serial_class(item)
        if serial:
            locks.append(f"serial:{serial}")
        for lock in locks[1:]:
            parent[find(lock)] = find(locks[0])
        if locks:
            held.append((item, locks))
    for item, locks in held:
        item.add_marker(pytest.mark.xdist_group(find(locks[0]).split(":", 1)[1]))


# ── One test: its deadline, its serial describe, the facts of its report ──────────────────────────────


def _serial_class(item: pytest.Item) -> str | None:
    cls = getattr(item, "cls", None)
    if cls is not None and any(mark.kwargs.get("mode") == "serial" for mark in item.iter_markers("aqa_describe")):
        return str(cls.__qualname__)
    return None


def _locks_of(item: pytest.Item) -> list[str]:
    """A test's own `lock=` and its describes'."""
    own = item.get_closest_marker("aqa_test")
    return [*(lock for mark in item.iter_markers("aqa_describe") for lock in mark.kwargs.get("locks", [])), *(own.kwargs.get("locks", []) if own else [])]


@pytest.hookimpl(wrapper=True, tryfirst=True)
def pytest_runtest_setup(item: pytest.Item) -> Any:
    project = project_of(item)
    timing = projects.timing_of(project)
    state = begin(timing.test_s, timing.action_ms, timing.navigation_ms)
    state.locks = _locks_of(item)
    state.spec = str(Path(str(item.path)).resolve())
    state.project = project
    state.output_dir = output_folder(item, str(item.config.getoption("--output", "test-results") or "test-results"))
    state.update_snapshots = snapshot_mode(item.config)
    reset(item)
    if RAW_FAILURE in item.stash:
        del item.stash[RAW_FAILURE]
    return (yield)


class SerialDescribes:
    """A serial describe's tests after its failed one are not run. The skip is a plain setup hook (as pytest's own
    skipping plugin's): raised in a wrapper before its `yield`, the inner wrappers (logging, Allure) never start and
    their teardown breaks. A describe fails on a test's final failure only — a try pytest-rerunfailures runs again
    ("rerun") leaves its retry to run."""

    def __init__(self) -> None:
        self.failed: set[str] = set()  # the serial describes of this process with a failed test

    @pytest.hookimpl(tryfirst=True)
    def pytest_runtest_setup(self, item: pytest.Item) -> None:
        serial = _serial_class(item)
        if serial and serial in self.failed:
            pytest.skip(SERIAL)

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        facts = _facts_of(report)
        if facts and facts.get("serial") and report.outcome == "failed" and facts.get("when") != "teardown":
            self.failed.add(str(facts["serial"]))


@pytest.hookimpl(wrapper=True)
def pytest_runtest_call(item: pytest.Item) -> Any:
    result = yield
    state = current()
    if state is not None and state.left_ms() < 0:
        raise state.out_of_time()
    return result


@pytest.hookimpl(wrapper=True)
def pytest_runtest_teardown(item: pytest.Item) -> Any:
    """The teardown gets the project's own timeouts back; after it, the test's output folder (its trace, written as its
    context closes) loses every secret before any report copies it — then the failure's screenshot, video and trace join
    the test in the Allure report, as the TypeScript report attaches them."""
    restore_timeouts()
    try:
        return (yield)
    finally:
        state = current()
        folder = Path(state.output_dir) if state and state.output_dir else None
        if folder and folder.is_dir():
            from src.reporting.secret_scrub import scrub_file, secret_forms

            secrets = secret_forms()
            for file in folder.rglob("*"):
                if file.is_file():
                    scrub_file(file, secrets)
            for file in sorted(folder.glob("test-failed-*.png")):
                attach_artifact("screenshot", file, "image/png", "png")
            for file in sorted(folder.glob("*.webm")):
                attach_artifact("video", file, "video/webm", "webm")
            if (folder / "trace.zip").is_file():
                attach_artifact("trace", folder / "trace.zip", "application/vnd.allure.playwright-trace", "zip")


_uncommitted: set[str] | None = None  # memo: the files git holds as new or changed, read once


def _uncommitted_files() -> set[str]:
    """Files not committed yet — a spec among them has not been green on the stand as it is now."""
    global _uncommitted  # memo: the files git holds as new or changed, read once
    if _uncommitted is None:
        found: set[str] = set()
        try:

            def git(*args: str) -> list[str]:
                out = subprocess.run(["git", *args], cwd=HOME, capture_output=True, text=True, check=True).stdout
                return [line for line in out.split("\n") if line]

            root = Path(git("rev-parse", "--show-toplevel")[0])
            for file in [*git("diff", "--name-only", "HEAD"), *git("ls-files", "--others", "--exclude-standard", "--full-name")]:
                found.add(str((root / file).resolve()).lower())
        except (OSError, subprocess.CalledProcessError, IndexError):
            pass
        _uncommitted = found
    return _uncommitted


def _raw(excinfo: pytest.ExceptionInfo[BaseException]) -> str:
    """The error's text as the readable message reads it: Playwright's own words, `assert`'s with pytest's comparison."""
    error = excinfo.value
    if isinstance(error, AssertionError):
        return excinfo.exconly()
    # Playwright's own words, pytest.fail's, and the kit's deadline (steps.py) say what failed without a class name.
    if type(error).__module__.startswith("playwright") or isinstance(error, (pytest.fail.Exception, TestTimeout)):
        return str(error)
    return f"{type(error).__name__}: {error}"


def _frames(item: pytest.Item, excinfo: pytest.ExceptionInfo[BaseException]) -> tuple[int | None, str | None, str | None]:
    """The innermost line of the test's own span in the traceback, the innermost line of the test home's code, and the
    trace the report shows: only the test home's own lines, innermost first, each with its code (the TypeScript pack's
    readableTrace)."""
    spec = Path(str(item.path)).resolve()
    start, last = span_of(item)
    own_line = None
    own_frame = None
    trace: list[str] = []
    for entry in excinfo.traceback:
        path = Path(str(entry.path)).resolve()
        line = entry.lineno + 1
        if path == spec and start <= line <= last:
            own_line = line
        if HOME in path.parents and "site-packages" not in path.parts and ".venv" not in path.parts and path != PLUGIN:
            own_frame = f"at {_rel(path)}:{line}"
            try:
                code = str(entry.statement).strip().split("\n")[0]
            except Exception:  # noqa: BLE001 — a frame whose source is gone still names its line
                code = ""
            trace.insert(0, f"{own_frame}{f'  {code}' if code else ''}")
    return own_line, own_frame, mask_secrets("\n".join(trace)) or None


def _listed(title: str, lines: str) -> str:
    return f"{title}:\n" + "\n".join(f"- {line}" for line in lines.split("\n")[:5])


# What a failure keeps until the test's teardown, when its fixtures have noted everything (the page, the app's messages).
RAW_FAILURE = pytest.StashKey[dict[str, Any]]()


def _aria_of(raw: str) -> str | None:
    """The aria snapshot Playwright prints under a failed check of an element (Python's "Aria snapshot:" block)."""
    parts = re.split(r"\n\s*Aria snapshot:\s*\n", raw, maxsplit=1)
    return parts[1] if len(parts) > 1 else None


def _app_of(item: pytest.Item) -> str:
    from src.setup.platforms import default_platform

    project = project_of(item)
    return projects.app_of(project) if project else default_platform()


# What moved under a red test, read once per test (its failure is read at the call and again at the teardown).
MOVED = pytest.StashKey[dict[str, Any] | None]()


def _product_change(item: pytest.Item, details: str, raw: str) -> dict[str, Any]:
    """Whether the product changed rather than broke: its contract and its page at the failure (product_change.py) —
    the page's snapshot the `page` fixture kept as the error context, else the one under the failed check; a dialog
    open on it; and what moved under the test since its app's last green run (what_changed.py, a regression run)."""
    app = _app_of(item)
    context = first_note(item, "error-context") or error_context(_aria_of(raw))
    if MOVED not in item.stash:
        file = _rel(item.path)
        item.stash[MOVED] = what_changed_of(HOME, app, file, plan_of(file, HOME), details, raw)
    return {
        "contract": contract_finding(app, details),
        "screen": screen_finding(details, context) or reworded_in_product(details, app),
        "dialog": open_dialog(context),
        "changed": item.stash[MOVED],
    }


def _failure(
    item: pytest.Item, raw: str, frame_line: int | None, own_frame: str | None, failed_steps: list[str], passed: bool = False, trace: str | None = None
) -> dict[str, Any]:
    """A failure explained: its verdict and cause, what to check by hand, the message as the report reads it — with
    what the test's fixtures noted about it so far (src/reporting/notes.py)."""
    notes = notes_of(item)
    page = first_note(item, "page-at-failure")
    background = first_note(item, "background-errors")
    session_ended = first_note(item, "session-ended")
    from src.setup.known_bugs import waiting_for

    bug = first_note(item, "known-bug")
    # A stand-data failure (expect_stand_data) says itself what to check by hand.
    details, _, own_check = readable_message(raw).partition("\nCheck by hand:")
    step = failed_steps[-1] if failed_steps else None
    case = CASE_ID.match(_title_of(item))
    unproven = not passed and str(Path(str(item.path)).resolve()).lower() in _uncommitted_files()
    changed = {} if passed else _product_change(item, details, raw)
    explained = explain_failure(
        FailureFacts(
            message=details,
            passed=passed,
            known_bug={"ticket": bug["ticket"], "step": bug["step"], "kind": bug.get("kind") or "filed", "since": bug.get("since") or "", "came_back": bool(bug.get("came_back"))} if bug else None,
            step=step,
            case_id=case.group(1) if case else None,
            page=page,
            own_frame=own_frame,
            background=background,
            session_ended=bool(session_ended),
            unproven=unproven,
            contract=changed.get("contract"),
            screen=changed.get("screen"),
            changed=changed.get("changed"),
        )
    )
    check_by_hand = own_check.strip() if explained.cause == "stand data" and own_check.strip() else explained.check_by_hand
    cause = f"{explained.cause} {bug['ticket']}" if bug and explained.cause.startswith("known bug") else explained.cause
    app = _app_of(item)
    file = _rel(item.path)
    moved = changed.get("changed") or {}
    links, line = _product_links(explained.cause, app, file, changed.get("dialog"), moved, passed)
    parts = [f"{explained.verdict}\nCause: {cause}" + (f"\n{line}" if line else "")]
    if explained.note:
        parts.append(explained.note)
    parts.append(details)
    if page:
        parts.append(f"Page: {mask_secrets(page)}")
    for kind, title in (("app-messages", "Messages the app showed during the test"),):
        if notes.get(kind):
            parts.append(_listed(title, notes[kind][0]))
    for kind in ("new-tab", "session-ended"):
        if notes.get(kind):
            parts.append(notes[kind][0])
    if background:
        parts.append(_listed("Background errors during the test", background))
    parts.append(f"Check by hand: {check_by_hand}")
    return {
        "cause": explained.cause,
        "verdict": explained.verdict,
        "check_by_hand": check_by_hand,
        "note": explained.note,
        "step": step,
        "ticket": waiting_for(bug) if bug else None,
        "message": _scrubbed(mask_secrets("\n\n".join(parts))),
        "headline": _scrubbed(details.split("\n", 1)[0]),
        "trace": _scrubbed(trace) if trace else None,
        "bugUrl": bug.get("url") if bug else None,
        "frameLine": frame_line,
        "locator": missed_locator(raw) if explained.cause == "element not found" else None,
        "app": app,
        "dialog": None if passed else changed.get("dialog"),
        "changed": changed.get("changed"),
        "links": links,
    }


def product_since() -> dict[str, Any] | None:
    """reports/product-since.json as AQA_PRODUCT_SINCE names it — only a run that looked at the product (test:regression)."""
    file = os.environ.get("AQA_PRODUCT_SINCE")
    try:
        return json.loads(Path(file).read_text(encoding="utf-8")) if file else None
    except (OSError, ValueError):
        return None


def _product_links(cause: str, app: str, file: str, dialog: str | None, moved: dict[str, Any], passed: bool) -> tuple[list[dict[str, str]], str | None]:
    """A failure's ticket links and the line under its cause (readable-allure.reporter.ts): the commit that changed what
    it checks, linked to its ticket; without a change found under it, the merges near it — context, each a link (the
    address from specs/known-bugs.md `ticket link:`; none without a tracker)."""
    from src.setup.known_bugs import ticket_url

    links: list[dict[str, str]] = []
    changed_by = (moved.get("product") or {}).get("ticket")
    if changed_by and ticket_url(changed_by):
        links.append({"url": ticket_url(changed_by) or "", "name": f"{changed_by} — changed what it checks"})
    product = None if passed or moved.get("product") or moved.get("test") else product_since()
    if not product:
        return links, None
    apps = product.get("apps") or {}
    near = hold_to_product({"outcome": "unexpected", "cause": cause, "app": app, "file": str(HOME / file), "plan": plan_of(file, HOME), "dialog": dialog}, apps, HOME)
    since = (apps.get(app) or {}).get("since")
    line = None
    if near.get("productChange"):
        hint = near["productChange"]
        tickets = ": " + ", ".join(hint["tickets"]) if hint["tickets"] else ""
        named = ' "' + hint["dialog"] + '"' if hint.get("dialog") else ""
        line = f"The product probably changed{tickets} — a dialog{named} was open while the test waited."
    elif near.get("mergedNearby"):
        line = f"Merged nearby since {since or 'the last green run'}: {', '.join(near['mergedNearby'])} — where to start looking, not the verdict."
    elif near.get("productQuiet") and since:
        line = f"Nothing merged near this test since {since}."
    for ticket in (near.get("productChange") or {}).get("tickets") or near.get("mergedNearby") or []:
        url = ticket_url(ticket)
        if url:
            links.append({"url": url, "name": f"{ticket} — merged nearby"})
    return links, line


def _scrubbed(text: str) -> str:
    """A report text with every .env secret taken out (src/reporting/secret_scrub.py)."""
    from src.reporting.secret_scrub import scrubbed_text

    return scrubbed_text(text)


def _scrub_report(report: pytest.TestReport) -> None:
    """The report's own text — the failure pytest prints, the output it captured — without a .env secret, before the
    terminal or Allure prints it."""
    from src.reporting.secret_scrub import scrubbed_text, secret_forms

    secrets = secret_forms()
    report.sections = [(name, scrubbed_text(content, secrets)) for name, content in report.sections]
    if report.longrepr is not None and not isinstance(report.longrepr, tuple):
        text = str(report.longrepr)
        clean = scrubbed_text(text, secrets)
        if clean != text:
            report.longrepr = clean


def _known_bug_outcome(item: pytest.Item, report: pytest.TestReport, failed_steps: list[str]) -> None:
    """A test of specs/known-bugs.md: failing at its step it is skipped (grey); passing it stays green, explained as
    "looks fixed" (the report's tag, the summary's retest line); once it passed on this machine, failing at its step
    again stays red — the bug came back."""
    bug = first_note(item, "known-bug")
    if not bug or report.when != "call":
        return
    if report.passed:
        message = f'The test passed, though {bug["ticket"]} made it fail at step "{bug["step"]}".'
        item.stash[RAW_FAILURE] = {"raw": message, "frame": None, "own": None, "trace": None, "steps": failed_steps, "passed": True}
    elif report.failed and failed_steps and failed_steps[-1] == bug["step"] and not bug.get("came_back"):
        report.outcome = "skipped"
        report.longrepr = (str(item.path), (item.location[1] or 0) + 1, f'Known bug {bug["ticket"]} — fails at step "{bug["step"]}"')


def _smoke_run(config: pytest.Config) -> bool:
    """A smoke run (`npm run test:smoke`, any run selecting `@smoke` alone): its report gathers every test under Smoke."""
    return [each.strip("'\"") for each in config.getoption("aqa_tags") or []] == ["@smoke"]


def _allure_facts(item: pytest.Item, file: str) -> dict[str, Any]:
    """What the report shows of the test beyond its run (src/reporting/allure_post.py): its place in the tree and its
    severity (report_tree.py), its tags, its describes, its project and its cases' links."""
    from src.setup.platforms import default_platform

    project = project_of(item)
    app = projects.app_of(project) if project else None
    own = item.get_closest_marker("aqa_test")
    cases = own.kwargs.get("cases", []) if own else []
    describes = [str(mark.kwargs["title"]) for mark in reversed(list(item.iter_markers("aqa_describe"))) if mark.kwargs.get("title")]
    found = [url_of(app or default_platform(), case) for case in cases]
    return {
        "labels": report_labels(file, _tags_of(item), app, _title_of(item), _smoke_run(item.config)),
        "tags": list(dict.fromkeys(tag.removeprefix("@") for tag in _tags_of(item))),
        "describes": describes,
        "links": [url for url in found if url],
    }


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo[None]) -> Any:
    report = yield
    file = _rel(item.path)
    own = item.get_closest_marker("aqa_test")
    state = end() if call.when == "teardown" else current()
    failed_steps = state.failed_steps() if state else []
    if report.failed and call.excinfo is not None and call.when != "teardown" and RAW_FAILURE not in item.stash:
        frame_line, own_frame, trace = _frames(item, call.excinfo)
        item.stash[RAW_FAILURE] = {"raw": _raw(call.excinfo), "frame": frame_line, "own": own_frame, "trace": trace, "steps": failed_steps, "passed": False}
    known_failure = report.failed
    _known_bug_outcome(item, report, failed_steps)
    _scrub_report(report)
    keep_report(item, report)
    facts: dict[str, Any] = {
        "when": call.when,
        "title": _title_of(item),
        "file": file,
        "abs": str(Path(str(item.path)).resolve()),
        "line": (item.location[1] or 0) + 1,
        "project": project_of(item),
        "plan": plan_of(file, HOME),
        "at": datetime.fromtimestamp(call.stop, timezone.utc).isoformat().replace("+00:00", "Z"),
        "failedSteps": failed_steps,
        "serial": _serial_class(item),
    }
    if call.when == "setup":
        facts["allure"] = _allure_facts(item, file)
    pending = item.stash.get(RAW_FAILURE, None)
    if report.skipped and known_failure and pending:
        # A known bug failing at its step: grey, with its cause and ticket.
        facts.update(_failure(item, pending["raw"], pending["frame"], pending["own"], pending["steps"], trace=pending["trace"]))
        facts["knownBug"] = True
    elif report.passed and call.when == "call" and pending and pending.get("passed"):
        # A known bug whose test passed: green, explained as "looks fixed" — the run remembers it (state/known-bugs-fixed.json).
        facts.update(_failure(item, pending["raw"], None, None, pending["steps"], True))
        facts["looksFixed"] = True
        bug = first_note(item, "known-bug") or {}
        facts["knownBugRow"] = {name: bug.get(name) for name in ("test", "layer", "ticket", "since")}
    elif report.skipped and call.excinfo is not None:
        longrepr = report.longrepr
        reason = SKIP_TEXT.sub("", str(longrepr[2] if isinstance(longrepr, tuple) else longrepr))
        facts["skip"] = reason
        facts["dead"] = reason == DEAD
        facts["notRun"] = reason in (DEAD, SERIAL)
        facts["declared"] = bool(own and own.kwargs.get("declared")) and reason.startswith("declared ")
    elif report.failed and pending and call.when != "teardown":
        facts.update(_failure(item, pending["raw"], pending["frame"], pending["own"], pending["steps"], pending["passed"], pending["trace"]))
    elif report.failed and call.excinfo is not None:
        frame_line, own_frame, trace = _frames(item, call.excinfo)
        facts.update(_failure(item, _raw(call.excinfo), frame_line, own_frame, failed_steps, trace=trace))
    if call.when == "teardown":
        # Everything is noted now: the failure read again with the page, the app's messages, the session.
        if pending and not facts.get("knownBug"):
            facts["final"] = _failure(item, pending["raw"], pending["frame"], pending["own"], pending["steps"], pending["passed"], pending["trace"])
        facts["leftover"] = bool(notes_of(item).get("cleanup-failed"))
        facts["slowAnswers"] = [line for each in notes_of(item).get("slow-answers", []) for line in str(each).splitlines()]
        facts["answerTimes"] = _answer_times(notes_of(item).get("answer-times", []))
        if RAW_FAILURE in item.stash:
            del item.stash[RAW_FAILURE]
    report.user_properties.append(("aqa", facts))
    return report


# ── The run summary (the controller: one process even under xdist) ───────────────────────────────────


def _facts_of(report: pytest.TestReport) -> dict[str, Any] | None:
    found = next((value for key, value in report.user_properties if key == "aqa"), None)
    return found if isinstance(found, dict) else None


class RunSummary:
    """Collects every test's reports and writes reports/run-summary.json|md at the session's end.

    Two pytest runs of one `npm run` (the stand smoke first, then the rest — scripts/pack/python/run.mjs) share
    one summary: AQA_RUN_ID names the run, and test-results/.aqa-run.json keeps what its earlier runs saw.
    AQA_SECOND_PASS names core's copy of the first pass's summary: this run is its second pass.
    """

    def __init__(self) -> None:
        self.started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        self.tests: dict[str, dict[str, Any]] = {}
        self.errors: list[dict[str, Any]] = []
        self.data: dict[str, Any] | None = None
        self.text = ""
        # Each test as the report shows it (allure_post.py) and the failed reports the terminal prints.
        self.shown: dict[str, dict[str, Any]] = {}
        self.failed_reports: dict[str, list[pytest.TestReport]] = {}
        # The known bugs whose test passed in this run — kept in state/known-bugs-fixed.json at the session's end.
        self.fixed_now: list[dict[str, Any]] = []

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        facts = _facts_of(report)
        if facts is None:
            return
        test = self.tests.setdefault(report.nodeid, {"phases": {}, "earlier": None, "leftover": False, "slowAnswers": [], "answerTimes": {}})
        # An undo that failed on any try leaves its data behind, though a retry's phases replace the try's.
        test["leftover"] = test["leftover"] or bool(facts.get("leftover"))
        test.setdefault("slowAnswers", []).extend(facts.get("slowAnswers") or [])
        for where, times in (facts.get("answerTimes") or {}).items():
            test.setdefault("answerTimes", {}).setdefault(where, []).extend(times)
        if report.failed:
            self.failed_reports.setdefault(report.nodeid, []).append(report)
        if report.outcome == "rerun":
            # A failed try that is tried again (pytest-rerunfailures): its cause stays for a pass on the retry.
            if facts.get("cause") and facts.get("cause") != "known bug" and test["earlier"] is None:
                test["earlier"] = facts
            test["phases"] = {}
            return
        test["phases"][facts["when"]] = {**facts, "outcome": report.outcome}

    def pytest_collectreport(self, report: pytest.CollectReport) -> None:
        if not report.failed:
            return
        text = str(report.longrepr)
        file = report.nodeid.split("::")[0] or None
        line = None
        if file:
            name = re.escape(Path(file).name)
            found = re.search(rf'{name}", line (\d+)', text) or re.search(rf"{name}:(\d+)", text)
            line = int(found.group(1)) if found else None
        said = [each[1:].strip() for each in text.split("\n") if each.startswith("E ")]
        message = next((each for each in reversed(said) if re.match(r"^\w+(?:Error|Exception)\b", each)), None) or (said[-1] if said else text.split("\n")[0])
        self.errors.append({"file": file, "line": line, "message": headline(message)})

    def pytest_internalerror(self, excrepr: Any) -> None:
        self.errors.append({"file": None, "line": None, "message": headline(str(excrepr).strip().split("\n")[-1])})

    def _entries_and_rows(self) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        entries, rows = [], []
        for nodeid, test in self.tests.items():
            phases = test["phases"]
            if not phases:
                continue
            base = phases.get("setup") or next(iter(phases.values()))
            teardown = phases.get("teardown") or {}
            failed = next((phases[w] for w in ("setup", "call", "teardown") if w in phases and phases[w]["outcome"] == "failed"), None)
            if failed is not None and failed is not teardown and teardown.get("final"):
                # The failure as the teardown read it, with everything the test's fixtures noted.
                failed = {**failed, **teardown["final"]}
            skipped = next((phases[w] for w in ("setup", "call") if w in phases and phases[w]["outcome"] == "skipped"), None)
            known = skipped if skipped and skipped.get("knownBug") and not failed else None
            call = phases.get("call") or {}
            looks = {**call, **(teardown.get("final") or {})} if call.get("looksFixed") and not failed else None
            earlier = test["earlier"]
            project = base.get("project")
            if failed:
                status, outcome, shown = "failed", "unexpected", failed
            elif known:
                # A known bug still failing at its step: grey in the report, counted as a known bug.
                status, outcome, shown = "skipped", "expected", known
            elif looks:
                # A known bug whose test passed: green, counted as passed — the summary lists it for its ticket's retest.
                status, outcome, shown = "passed", "expected", looks
                self.fixed_now.append(call.get("knownBugRow") or {})
            elif skipped:
                status, outcome, shown = "skipped", "skipped", None
            else:
                status, outcome, shown = "passed", "flaky" if earlier else "expected", earlier
            # Not run: skipped with no reason, because its app's stand smoke failed (Playwright's dependency) or an
            # earlier test of its serial describe failed (Playwright's serial mode).
            ran = bool(known) or not (skipped and not failed and (skipped.get("notRun") or not skipped.get("skip")))
            last = phases.get("teardown") or phases.get("call") or base
            leftover = test["leftover"]
            entry = {"id": nodeid, "title": base["title"], "file": base["abs"], "line": base["line"], "project": project, "plan": base.get("plan"), "outcome": outcome, "leftover": leftover, "slowAnswers": list(dict.fromkeys(test.get("slowAnswers") or [])), "answerTimes": test.get("answerTimes") or {}}
            if skipped and not failed and not known and skipped.get("skip"):
                # Why it was skipped — the summary names the accounts this machine has no credentials for.
                entry["skip"] = skipped["skip"]
            if shown:
                entry.update({key: shown.get(key) for key in ("verdict", "cause", "check_by_hand", "note", "step", "ticket", "locator", "app", "dialog", "changed")})
            if known:
                failed = known
            if looks:
                failed = looks
            self.shown[nodeid] = self._shown_of(base, failed, status, earlier)
            if looks:
                # Green in the report: its text as the description, a "looks fixed" tag (allure_post.py).
                view = self.shown[nodeid]
                view["looksFixed"] = view.pop("message", None)
                view.pop("status", None)
            entries.append(entry)
            reason = None if not skipped or skipped.get("dead") or skipped.get("declared") else skipped.get("skip") or None
            layer = re.match(r"^tests/([^/]+)/", base["file"])
            rows.append(
                {
                    "id": nodeid,
                    "file": base["file"],
                    "line": base["line"],
                    "title": base["title"],
                    "project": project,
                    "app": projects.app_of(project) if project else None,
                    "layer": layer.group(1) if layer else None,
                    "browser": projects.other_browser(project) if project else None,
                    "status": status,
                    "ran": ran,
                    "passedOnRetry": bool(earlier) and status == "passed",
                    "cause": failed["cause"] if failed else (earlier["cause"] if earlier and status == "passed" else None),
                    "failedSteps": failed.get("failedSteps", []) if failed else [],
                    "frameLine": failed.get("frameLine") if failed else None,
                    "message": failed["message"] if failed else reason,
                    "at": last["at"],
                }
            )
        return entries, rows

    @staticmethod
    def _shown_of(base: dict[str, Any], failed: dict[str, Any] | None, status: str, earlier: dict[str, Any] | None) -> dict[str, Any]:
        """The test as the report shows it: its place, tags and links (the setup's facts) and how it ended."""
        shown: dict[str, Any] = {"title": base["title"], "project": base.get("project"), "allure": base.get("allure") or {}}
        if failed:
            shown.update({key: failed.get(key) for key in ("verdict", "cause", "message", "headline", "trace", "bugUrl", "ticket", "links")})
            shown["status"] = status
        shown["flaky"] = status == "passed" and bool(earlier)
        if earlier:
            shown["earlier"] = {key: earlier.get(key) for key in ("verdict", "cause", "message", "headline", "trace")}
        return shown

    def _readable_first(self) -> None:
        """Each failed test's readable line — its verdict, cause and what failed — above pytest's traceback."""
        for nodeid, reports in self.failed_reports.items():
            shown = self.shown.get(nodeid) or {}
            if not shown.get("cause"):
                continue
            line = f"{shown['verdict']} · {shown['cause']}: {shown.get('headline') or ''}".rstrip(": ")
            for report in reports:
                if report.outcome == "failed" and not isinstance(report.longrepr, (tuple, ReadableFirst)) and report.longrepr is not None:
                    report.longrepr = ReadableFirst(line, report.longrepr)  # type: ignore[assignment]

    @pytest.hookimpl(trylast=True)
    def pytest_sessionfinish(self, session: pytest.Session) -> None:
        entries, rows = self._entries_and_rows()
        self._readable_first()
        remember_fixed([row for row in self.fixed_now if row])
        alluredir = getattr(session.config.option, "allure_report_dir", None)
        if alluredir:
            rewrite_results(Path(alluredir).resolve(), self.shown, product_since())
        first_pass = os.environ.get("AQA_SECOND_PASS")
        if first_pass and Path(first_pass).is_file():
            first = json.loads(Path(first_pass).read_text(encoding="utf-8"))
            data = after_second_pass(first, entries, HOME, product_since())
            results = summary_results(rows, first.get("results", []))
            errors = [*first.get("errors", []), *self.errors]
        else:
            started, entries, results, errors = self._with_earlier_runs(entries, rows)
            data = run_summary(entries, started, HOME, bool(os.environ.get("AQA_RUNNER")), product_since())
        self.text, markdown = rendered(data, HOME)
        self.data = data
        reports = HOME / "reports"
        reports.mkdir(parents=True, exist_ok=True)
        (reports / "run-summary.md").write_text(mask_secrets(markdown), encoding="utf-8", newline="\n")
        summary = {"version": 1, **data, "results": results, "errors": errors}
        (reports / "run-summary.json").write_text(mask_secrets(json.dumps(summary, indent=2, ensure_ascii=False)), encoding="utf-8", newline="\n")

    def _with_earlier_runs(self, entries: list[dict[str, Any]], rows: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
        """This run's entries, rows and errors after those of the earlier runs of the same `npm run` (AQA_RUN_ID)."""
        run_id = os.environ.get("AQA_RUN_ID")
        store = HOME / "test-results" / ".aqa-run.json"
        earlier: dict[str, Any] = {}
        if run_id and store.is_file():
            try:
                earlier = json.loads(store.read_text(encoding="utf-8"))
            except ValueError:
                earlier = {}
            if earlier.get("runId") != run_id:
                earlier = {}
        now = {entry["id"] for entry in entries}
        merged = {
            "runId": run_id,
            "startedAt": earlier.get("startedAt", self.started),
            "entries": [*(e for e in earlier.get("entries", []) if e["id"] not in now), *entries],
            "results": summary_results(rows, earlier.get("results", [])),
            "errors": [*earlier.get("errors", []), *self.errors],
        }
        if run_id:
            store.parent.mkdir(parents=True, exist_ok=True)
            store.write_text(json.dumps(merged), encoding="utf-8", newline="\n")
        return merged["startedAt"], merged["entries"], merged["results"], merged["errors"]

    def pytest_terminal_summary(self, terminalreporter: Any) -> None:
        data = self.data
        # A green session another of the same run follows (the stand smoke first): the last one sums the run up.
        quiet = bool(os.environ.get("AQA_MORE_SESSIONS")) and data is not None and not (data["tests"] or data["slow"] or data["leftovers"])
        # A first pass the runner's second pass follows (a red test it runs again): the second pass sums the run up, once.
        second_follows = (
            data is not None
            and bool(os.environ.get("AQA_RUNNER"))
            and not os.environ.get("AQA_SECOND_PASS")
            and any(test.get("secondPass") == "no second pass — the run stopped before it" for test in data["tests"])
        )
        quiet = quiet or second_follows
        if data and data["counts"]["total"] and not quiet:
            for line in self.text.split("\n"):
                terminalreporter.write_line(line)
