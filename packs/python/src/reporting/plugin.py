"""The kit's pytest plugin (registered by the root conftest.py): its markers, its projects and selection, retries,
locks and the test's deadline, and the run summary every run writes (scripts/pack/contracts.md §Run summary).

    pytest -m "regression and not flaky"              tags as markers (`@cross-browser` → cross_browser)
    pytest --aqa-tags="@smoke|Checkout"               a regex on a test's tags and title, as Playwright's --grep
    pytest --aqa-exclude="@flaky|@wip"                the same, leaving the matching tests out
    pytest --aqa-project="ui*" --aqa-project=e2e:shop the kit's projects (src/reporting/projects.py), globs
    pytest --aqa-at=tests/ui/…/cart_ui_test.py:12     the test written at that line
    pytest --aqa-feature=wishlist                     the feature folder's tests (tests/<api|ui>/<app>/<area>/<feature>/)
    pytest --aqa-retries=0                            every test's retries (else: smoke 0, e2e 1, the rest 2 in CI, 1 here)
    pytest --aqa-dead-apps=shop                       the apps whose sign-in smoke failed: their tests are not run

Give them with `=`: pytest reads a separate argument starting with @ as a file of arguments. `npm run test*` passes
them (scripts/pack/python/run.mjs); a direct pytest run works too and writes the same summary.

Projects: each test runs once per project it belongs to — the plugin parametrizes it (`test_x[ui:shop]`) and gives the
project's browser, phone and address to pytest-playwright's fixtures (src/fixtures/base.py). Retries are
pytest-rerunfailures' (a `flaky(reruns=n)` marker per test). A test's `lock=` (and its describe's) puts the tests
sharing a lock in one xdist group, so they never run at once; a serial describe is one group, and its tests after a
failure are skipped.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from datetime import datetime, timezone
from inspect import getsourcelines
from pathlib import Path
from typing import Any

import pytest

from src.reporting import projects, tags
from src.reporting.failure_cause import FailureFacts, explain_failure
from src.reporting.readable_error import headline, mask_secrets, missed_locator, readable_message
from src.reporting.run_summary import after_second_pass, rendered, run_summary, summary_results
from src.reporting.steps import begin, current, end

MARKERS = {
    "aqa_test": "aqa_test(title, tags, cases, locks, declared): the kit's @test",
    "aqa_describe": "aqa_describe(title, tags, locks, mode): the kit's @describe / describe_tags",
    "aqa_use": "aqa_use(role, session): the kit's @use",
    "aqa_apps": "aqa_apps(predicate): the apps a check of the sign-in smoke is declared for",
    "allure_label": "allure_label(value, label_type): an Allure label (allure-pytest's own when installed)",
    "xdist_group": "xdist_group(name): the tests sharing a lock run in one worker (pytest-xdist's own when installed)",
}
HOME = Path(__file__).resolve().parents[2]
DEAD = "not run: its app's sign-in smoke failed"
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
    group.addoption("--aqa-dead-apps", default="", help="apps whose sign-in smoke failed (comma-separated): their tests are not run")
    group.addoption("--aqa-retries", type=int, default=None, help="every test's retries (default: per project)")


def pytest_configure(config: pytest.Config) -> None:
    registered = {line.split(":")[0].split("(")[0].strip() for line in config.getini("markers")}
    for name, text in MARKERS.items():
        if name not in registered:
            config.addinivalue_line("markers", text)
    tags.bind(config)
    _projects_instead_of_browsers(config)
    # The controller writes the summary (an xdist worker never); a listing (--collect-only) runs nothing and keeps it.
    if not hasattr(config, "workerinput") and not config.option.collectonly:
        config.pluginmanager.register(RunSummary(), "aqa-run-summary")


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
    if len(kept) != len(items):
        config.hook.pytest_deselected(items=[item for item in items if item not in kept])
        items[:] = kept

    dead = {app for app in str(config.getoption("aqa_dead_apps") or "").split(",") if app}
    retries = config.getoption("aqa_retries")
    reruns = config.pluginmanager.hasplugin("rerunfailures")
    for item in items:
        project = project_of(item)
        if dead and project and projects.kind_of(project) != "smoke" and projects.app_of(project) in dead:
            item.add_marker(pytest.mark.skip(reason=DEAD))
        if reruns:
            item.add_marker(pytest.mark.flaky(reruns=retries if retries is not None else projects.retries_of(project)), append=False)
    _group_by_locks(items)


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
        locks = [f"lock:{lock}" for mark in item.iter_markers("aqa_describe") for lock in mark.kwargs.get("locks", [])]
        own = item.get_closest_marker("aqa_test")
        locks += [f"lock:{lock}" for lock in (own.kwargs.get("locks", []) if own else [])]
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
_serial_failed: set[str] = set()  # memo: the serial describes of this process with a failed test


def _serial_class(item: pytest.Item) -> str | None:
    cls = getattr(item, "cls", None)
    if cls is not None and any(mark.kwargs.get("mode") == "serial" for mark in item.iter_markers("aqa_describe")):
        return str(cls.__qualname__)
    return None


@pytest.hookimpl(wrapper=True, tryfirst=True)
def pytest_runtest_setup(item: pytest.Item) -> Any:
    timing = projects.timing_of(project_of(item))
    begin(timing.test_s, timing.action_ms, timing.navigation_ms)
    serial = _serial_class(item)
    if serial and serial in _serial_failed:
        pytest.skip("not run: an earlier test of its serial describe failed")
    return (yield)


@pytest.hookimpl(wrapper=True)
def pytest_runtest_call(item: pytest.Item) -> Any:
    result = yield
    state = current()
    if state is not None and state.left_ms() < 0:
        raise state.out_of_time()
    return result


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
    if type(error).__module__.startswith("playwright") or isinstance(error, pytest.fail.Exception):
        return str(error)
    return f"{type(error).__name__}: {error}"


def _frames(item: pytest.Item, excinfo: pytest.ExceptionInfo[BaseException]) -> tuple[int | None, str | None]:
    """The innermost line of the test's own span in the traceback, and the innermost line of the test home's code."""
    spec = Path(str(item.path)).resolve()
    start, last = span_of(item)
    own_line = None
    own_frame = None
    for entry in excinfo.traceback:
        path = Path(str(entry.path)).resolve()
        line = entry.lineno + 1
        if path == spec and start <= line <= last:
            own_line = line
        if HOME in path.parents and "site-packages" not in path.parts and ".venv" not in path.parts:
            own_frame = f"at {_rel(path)}:{line}"
    return own_line, own_frame


def _plan_of(file: str) -> str | None:
    parts = file.split("/")
    if len(parts) == 6 and parts[1] in ("api", "ui"):
        return f"specs/{parts[2]}/{parts[3]}/{parts[4]}/{parts[4]}.md"
    if len(parts) == 5 and parts[1] == "e2e" and parts[4].endswith("_e2e_test.py"):
        return f"specs/e2e/{parts[2]}/{parts[3]}/{parts[4][: -len('_e2e_test.py')].replace('_', '-')}.md"
    return None


def _failure(item: pytest.Item, excinfo: pytest.ExceptionInfo[BaseException], failed_steps: list[str]) -> dict[str, Any]:
    """A failure explained: its verdict and cause, what to check by hand, the message as the report reads it."""
    raw = _raw(excinfo)
    frame_line, own_frame = _frames(item, excinfo)
    details = readable_message(raw)
    step = failed_steps[-1] if failed_steps else None
    case = CASE_ID.match(_title_of(item))
    unproven = str(Path(str(item.path)).resolve()).lower() in _uncommitted_files()
    explained = explain_failure(FailureFacts(message=details, step=step, case_id=case.group(1) if case else None, own_frame=own_frame, unproven=unproven))
    parts = [f"{explained.verdict}\nCause: {explained.cause}"]
    if explained.note:
        parts.append(explained.note)
    parts += [details, f"Check by hand: {explained.check_by_hand}"]
    return {
        "cause": explained.cause,
        "verdict": explained.verdict,
        "check_by_hand": explained.check_by_hand,
        "note": explained.note,
        "step": step,
        "message": mask_secrets("\n\n".join(parts)),
        "frameLine": frame_line,
        "locator": missed_locator(raw) if explained.cause == "element not found" else None,
    }


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo[None]) -> Any:
    report = yield
    file = _rel(item.path)
    own = item.get_closest_marker("aqa_test")
    state = end() if call.when == "teardown" else current()
    failed_steps = state.failed_steps() if state else []
    facts: dict[str, Any] = {
        "when": call.when,
        "title": _title_of(item),
        "file": file,
        "abs": str(Path(str(item.path)).resolve()),
        "line": (item.location[1] or 0) + 1,
        "project": project_of(item),
        "plan": _plan_of(file),
        "at": datetime.fromtimestamp(call.stop, timezone.utc).isoformat().replace("+00:00", "Z"),
        "failedSteps": failed_steps,
    }
    if report.skipped and call.excinfo is not None:
        longrepr = report.longrepr
        reason = SKIP_TEXT.sub("", str(longrepr[2] if isinstance(longrepr, tuple) else longrepr))
        facts["skip"] = reason
        facts["dead"] = reason == DEAD
        facts["declared"] = bool(own and own.kwargs.get("declared")) and reason.startswith("declared ")
    elif report.failed and call.excinfo is not None:
        facts.update(_failure(item, call.excinfo, failed_steps))
        serial = _serial_class(item)
        if serial:
            _serial_failed.add(serial)
    report.user_properties.append(("aqa", facts))
    return report


# ── The run summary (the controller: one process even under xdist) ───────────────────────────────────


def _facts_of(report: pytest.TestReport) -> dict[str, Any] | None:
    found = next((value for key, value in report.user_properties if key == "aqa"), None)
    return found if isinstance(found, dict) else None


class RunSummary:
    """Collects every test's reports and writes reports/run-summary.json|md at the session's end.

    Two pytest runs of one `npm run` (the sign-in smoke first, then the rest — scripts/pack/python/run.mjs) share
    one summary: AQA_RUN_ID names the run, and test-results/.aqa-run.json keeps what its earlier runs saw.
    AQA_SECOND_PASS names core's copy of the first pass's summary: this run is its second pass.
    """

    def __init__(self) -> None:
        self.started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        self.tests: dict[str, dict[str, Any]] = {}
        self.errors: list[dict[str, Any]] = []
        self.data: dict[str, Any] | None = None
        self.text = ""

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        facts = _facts_of(report)
        if facts is None:
            return
        test = self.tests.setdefault(report.nodeid, {"phases": {}, "earlier": None})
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
            failed = next((phases[w] for w in ("setup", "call", "teardown") if w in phases and phases[w]["outcome"] == "failed"), None)
            skipped = next((phases[w] for w in ("setup", "call") if w in phases and phases[w]["outcome"] == "skipped"), None)
            earlier = test["earlier"]
            project = base.get("project")
            if failed:
                status, outcome, shown = "failed", "unexpected", failed
            elif skipped:
                status, outcome, shown = "skipped", "skipped", None
            else:
                status, outcome, shown = "passed", "flaky" if earlier else "expected", earlier
            # Not run: skipped with no reason, or because its app's sign-in smoke failed (Playwright's dependency).
            ran = not (skipped and not failed and (skipped.get("dead") or not skipped.get("skip")))
            last = phases.get("teardown") or phases.get("call") or base
            entry = {"id": nodeid, "title": base["title"], "file": base["abs"], "line": base["line"], "project": project, "plan": base.get("plan"), "outcome": outcome, "leftover": False}
            if shown:
                entry.update({key: shown.get(key) for key in ("verdict", "cause", "check_by_hand", "note", "step", "locator")})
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

    @pytest.hookimpl(trylast=True)
    def pytest_sessionfinish(self, session: pytest.Session) -> None:
        entries, rows = self._entries_and_rows()
        first_pass = os.environ.get("AQA_SECOND_PASS")
        if first_pass and Path(first_pass).is_file():
            first = json.loads(Path(first_pass).read_text(encoding="utf-8"))
            data = after_second_pass(first, entries, HOME)
            results = summary_results(rows, first.get("results", []))
            errors = [*first.get("errors", []), *self.errors]
        else:
            started, entries, results, errors = self._with_earlier_runs(entries, rows)
            data = run_summary(entries, started, HOME, bool(os.environ.get("AQA_RUNNER")))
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
        if data and (data["tests"] or data["slow"] or data["leftovers"]):
            for line in self.text.split("\n"):
                terminalreporter.write_line(line)
