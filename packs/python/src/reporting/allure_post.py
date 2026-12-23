"""The Allure report as the TypeScript pack's readable-allure.reporter.ts shows it, written over allure-pytest's result
files at the session's end (on the controller, after every xdist worker wrote its own) — the files only, never
allure-pytest's internals (allure-pytest is pinned to one minor in pyproject.toml):

- a failure opens with its verdict and cause and ends with what to check by hand (the plugin's readable text); its
  trace keeps only the test home's own lines; a failed step shows only its first line;
- three colours: a failure is red whatever broke (allure-pytest's "broken" is failed), a known bug still failing at its
  step is grey, a pass on a retry is marked unstable (the Categories tab, scripts/report/report-categories.mjs);
- every test gets its place in the tree and its severity (report_tree.py), its tags and its app as tags, its project
  as the `Project` parameter (the internal `aqa_project` parameter hidden) and as its parent suite, its describes as
  its sub-suite, its cases' TMS links, a known bug's issue link and the tickets of what moved under it or merged
  near it (plugin.py), its cause as a label; a run that looked at the product gets `environment.properties`;
- no tooling labels (host, thread, framework, language, package) and no fixture set-up / tear-down sections: what a
  test's own fixtures attached or stepped through goes to the test, the rest of a fixture is tooling. A fixture that
  failed with no step of its own showing it stays, as a failed `Setup` / `Cleanup` step of its tests.

A result is matched to its test by the `aqa-node` label the plugin gives every test (its pytest node id); the label is
dropped once the result is rewritten, so a later session of the same run (the smoke first, the second pass) leaves it.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from src.reporting.readable_error import headline

NODE_LABEL = "aqa-node"
TOOLING_LABELS = {"language", "framework", "package", "titlePath", "host", "thread", "parentSuite", "suite", "subSuite", "tag", NODE_LABEL}
HOOK_WORDS = {"befores": "Setup", "afters": "Cleanup"}


class ReadableFirst:
    """A failure's report text with its readable line first — what the terminal prints above pytest's traceback (the
    TypeScript pack's readable error). Anything else asked of it is the traceback's own (the short summary's crash line)."""

    def __init__(self, line: str, inner: Any) -> None:
        self.line = line
        self.inner = inner

    def toterminal(self, out: Any) -> None:
        out.line(self.line, red=True, bold=True)
        out.line("")
        if hasattr(self.inner, "toterminal"):
            self.inner.toterminal(out)
        else:
            out.line(str(self.inner))

    def __getattr__(self, name: str) -> Any:
        return getattr(self.inner, name)

    def __str__(self) -> str:
        return f"{self.line}\n\n{self.inner}"


def _read(file: Path) -> dict[str, Any] | None:
    try:
        return json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write(file: Path, data: dict[str, Any]) -> None:
    file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _status(value: Any) -> Any:
    return "failed" if value == "broken" else value


def _steps(steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each step red or green (never "broken"), a failed one showing only its first line."""
    for step in steps:
        step["status"] = _status(step.get("status"))
        details = step.get("statusDetails")
        if isinstance(details, dict) and details.get("message"):
            step["statusDetails"] = {"message": headline(str(details["message"]))}
        elif isinstance(details, dict):
            details.pop("trace", None)
        _steps(step.get("steps") or [])
    return steps


def _attachments(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The page snapshot at the failure is Markdown, as Playwright's error context is (allure-pytest has no such type)."""
    for item in items:
        if item.get("name") == "error-context":
            item["type"] = "text/markdown"
    return items


def _node_of(result: dict[str, Any]) -> str | None:
    return next((label.get("value") for label in result.get("labels", []) if label.get("name") == NODE_LABEL), None)


def _rewritten(result: dict[str, Any], shown: dict[str, Any] | None) -> dict[str, Any]:
    own = [label for label in result.get("labels", []) if label.get("name") not in TOOLING_LABELS]
    result["status"] = _status(result.get("status"))
    result["steps"] = _steps(result.get("steps") or [])
    result["parameters"] = [each for each in result.get("parameters") or [] if each.get("name") != "aqa_project"]
    if not shown:
        result["labels"] = own
        return result
    facts = shown.get("allure") or {}
    project = shown.get("project")
    labels = [{"name": "tag", "value": tag} for tag in facts.get("tags", [])]
    if project:
        labels.append({"name": "parentSuite", "value": project})
        result["parameters"].insert(0, {"name": "Project", "value": project})
    if facts.get("describes"):
        labels.append({"name": "subSuite", "value": " > ".join(facts["describes"])})
    # The tree's own labels replace allure-pytest's of the same name; the app's tag joins the test's own.
    replaced = {label["name"] for label in facts.get("labels", []) if label["name"] != "tag"}
    result["labels"] = [*labels, *(label for label in own if label.get("name") not in replaced), *facts.get("labels", [])]
    if shown.get("cause"):
        result["labels"].append({"name": "cause", "value": shown["cause"]})
    if shown.get("looksFixed"):
        # A known bug that passed: green, its text as the description and a tag (the summary asks for the retest).
        result["labels"].append({"name": "tag", "value": "looks fixed"})
        result["description"] = shown["looksFixed"]
    links = [link for link in result.get("links") or [] if link.get("type") != "tms"]
    links += [{"type": "tms", "url": url} for url in facts.get("links", [])]
    if shown.get("bugUrl"):
        links.append({"url": shown["bugUrl"], "name": shown.get("ticket"), "type": "issue"})
    # The commit that changed what it checks and the merges near it, each its ticket (plugin.py _product_links).
    links += [{**link, "type": "issue"} for link in shown.get("links") or []]
    result["links"] = links
    if shown.get("title"):
        result["name"] = shown["title"]
    if shown.get("status"):
        result["status"] = shown["status"]
    if shown.get("message"):
        result["statusDetails"] = {"message": shown["message"], **({"trace": shown["trace"]} if shown.get("trace") else {})}
    if shown.get("flaky"):
        result["statusDetails"] = {**(result.get("statusDetails") or {}), "flaky": True}
    return result


def _fold_fixtures(results: dict[str, tuple[Path, dict[str, Any]]], folder: Path) -> None:
    """Fixture containers out of the report: what a test's own fixture stepped through or attached goes to the test
    (set-up first, tear-down last); a fixture that failed with no failed step of its own becomes a failed Setup /
    Cleanup step of every test it served. A container of a test this session did not run is left alone."""
    containers = [(file, data) for file in folder.glob("*-container.json") if (data := _read(file)) is not None]
    added: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for file, container in sorted(containers, key=lambda each: each[1].get("start") or 0):
        if not container.get("children"):
            file.unlink(missing_ok=True)  # a fixture no test is a child of (a session's parameter) shows nothing
            continue
        children = [uuid for uuid in container["children"] if uuid in results]
        if not children:
            continue
        for kind, word in HOOK_WORDS.items():
            for fixture in container.get(kind) or []:
                steps = _steps(fixture.get("steps") or [])
                shown_inside = any(step.get("status") not in (None, "passed") for step in steps)
                if _status(fixture.get("status")) == "failed" and not shown_inside:
                    message = headline(str((fixture.get("statusDetails") or {}).get("message") or ""))
                    steps = [*steps, {"name": word, "status": "failed", "statusDetails": {"message": message} if message else {}, "start": fixture.get("start"), "stop": fixture.get("stop")}]
                elif len(children) > 1:
                    continue  # a fixture shared by several tests (the browser, a session) is tooling
                for uuid in children:
                    added.setdefault(uuid, {"befores": [], "afters": []})[kind].extend(steps)
                    if len(children) == 1:
                        results[uuid][1].setdefault("attachments", []).extend(fixture.get("attachments") or [])
        file.unlink(missing_ok=True)
    for uuid, steps in added.items():
        result = results[uuid][1]
        result["steps"] = [*steps["befores"], *(result.get("steps") or []), *steps["afters"]]


def write_environment(folder: Path, product: dict[str, Any] | None) -> None:
    """The product on the report's front page (Allure's Environment), as readable-allure.reporter.ts writes it: per app
    its ref and the merges since the last green run, one short row per ticket. Only a run that looked at the product."""
    from src.reporting.run_summary import area_of, merges_line, product_ref

    apps = (product or {}).get("apps") or {}
    if not apps:
        return
    several = len(apps) > 1

    def key(words: str) -> str:
        # Java properties: a space, a colon or an equals sign in a key is escaped; values keep theirs.
        return re.sub(r"([ :=])", r"\\\1", words)

    lines: list[str] = []
    for app, merges in apps.items():
        keyed, unkeyed = merges.get("keyed") or [], merges.get("unkeyed") or []
        tickets = [key(app + " " + each["key"] if several else each["key"]) + "=" + (area_of(each.get("paths") or []) or "merged") for each in keyed]
        count = f"{len(keyed)} tickets" + (f" + {len(unkeyed)}" if unkeyed else "") if keyed or unkeyed else "no changes"
        lines.append(f"{key('Product' + (f' {app}' if several else ''))}={product_ref(merges)}")
        lines.append(f"{key('Merged since' + (f' ({app})' if several else ''))}={merges['since']}{' (green)' if merges.get('sinceGreen') else ''} · {count}")
        lines.extend([*tickets[:12], f"{key('More')}=+{len(tickets) - 12}: {merges_line(merges)}"] if len(tickets) > 12 else tickets)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "environment.properties").write_text("\n".join(lines) + "\n", encoding="utf-8")


def rewrite_results(folder: Path, shown: dict[str, dict[str, Any]], product: dict[str, Any] | None = None) -> int:
    """Every result of this session's tests (an `aqa-node` label) as the report shows it, and the product on the
    report's front page (write_environment); returns how many results."""
    write_environment(folder, product)
    if not folder.is_dir():
        return 0
    tries: dict[str, list[tuple[Path, dict[str, Any]]]] = {}
    for file in folder.glob("*-result.json"):
        result = _read(file)
        node = _node_of(result) if result else None
        if result is not None and node is not None:
            tries.setdefault(node, []).append((file, result))
    results: dict[str, tuple[Path, dict[str, Any]]] = {}
    for node, each in tries.items():
        # pytest-rerunfailures' tries, one result each: the earlier ones failed with the first try's failure; a retry
        # carries its number (the TypeScript report's Retry parameter), so Allure shows them as the test's retries.
        each.sort(key=lambda one: one[1].get("start") or 0)
        for index, (file, result) in enumerate(each):
            view = shown.get(node)
            if view and index < len(each) - 1:
                view = {**view, **(view.get("earlier") or {}), "status": "failed", "flaky": False}
            rewritten = _rewritten(result, view)
            if index:
                rewritten["parameters"].append({"name": "Retry", "value": str(index), "excluded": True})
            results[str(result.get("uuid"))] = (file, rewritten)
    _fold_fixtures(results, folder)
    for file, result in results.values():
        result["attachments"] = _attachments(result.get("attachments") or [])
        _write(file, result)
    return len(results)
