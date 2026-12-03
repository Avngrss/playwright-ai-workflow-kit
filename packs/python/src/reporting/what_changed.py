"""What moved under a red test since its app's last green run — the Python pack's side of core's
scripts/report/what-moved.mjs (scripts/pack/contracts.md §What moved), the TypeScript pack's what-changed.ts in Python:
the needles taken out of the failure's own text — pytest-playwright's and Python's assertion words: the texts, test ids
and API paths it names — searched by core (its JSON filter, run with `node`) in the product's sources and the test's
own files. Only a run that looked at the product (test:regression → reports/product-since.json) has an answer; any
other run, and an app with no `product source:` line, has none, and the failure keeps its cause's verdict.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

ROLES = {
    "alert", "alertdialog", "button", "cell", "checkbox", "columnheader", "combobox", "dialog", "grid", "heading", "img", "link",
    "list", "listitem", "main", "menu", "menuitem", "navigation", "option", "radio", "region", "row", "rowheader", "tab", "table",
    "tablist", "tabpanel", "textbox", "tooltip", "true", "false", "visible", "hidden", "attached",
}  # fmt: skip
ANSI = re.compile(r"\x1b\[[0-9;]*m")
# The readable message's lines that name what the failure looked for (readable_error.py: the same words in both
# packs), and the raw error's call log line of the locator it waited for (the readable text drops the locator of a check).
NAMING = re.compile(r"^(?:Element|Expected|Received)(?: string)?:")
WAITED_FOR = re.compile(r"^\s*-\s*waiting for\b")
QUOTED = re.compile(r"'((?:[^'\\]|\\.)+)'|\"((?:[^\"\\]|\\.)+)\"")
TEST_ID = re.compile(r"(?:getByTestId|get_by_test_id)\(\s*(?:'((?:[^'\\]|\\.)+)'|\"((?:[^\"\\]|\\.)+)\")|\[data-test[\w-]*=[\"']?([^\"'\]]+)[\"']?\]")
# An API path the failure names: a request with its method, a path that answered, anything under /api/.
API = [re.compile(r"\b(?:GET|POST|PUT|PATCH|DELETE|HEAD) (/[^\s\"'?#)]+)"), re.compile(r"(?:^|\s)(/[^\s\"'?#)]+) answered \d{3}\b", re.M), re.compile(r"(/api/[^\s\"'?#)]+)")]


def _plain_text(text: str) -> bool:
    return (
        len(text) >= 3
        and text.lower() not in ROLES
        and not re.search(r"[\[\]=#>*{}]", text)
        and not re.fullmatch(r"\d+", text)
        and not re.match(r"https?:", text)
        and not text.startswith("/")
    )


def needles_of(readable: str, raw: str = "") -> dict[str, list[str]]:
    """The needles of a failure, from its readable message (readable_error.py) and its raw error: the quoted texts on
    the Element / Expected / Received lines and on the call log's "waiting for" line, the test ids its locator names,
    the API paths the message names (a request the action sent, a path that answered)."""
    lines = [line for line in readable.split("\n") if NAMING.match(line)] + [line for line in ANSI.sub("", raw).split("\n") if WAITED_FOR.match(line)]
    test_ids = list(dict.fromkeys((single or double or css).strip() for line in lines for single, double, css in TEST_ID.findall(line)))
    quoted = [(single or double).strip() for line in lines for single, double in QUOTED.findall(TEST_ID.sub("", line))]
    texts = [text for text in dict.fromkeys(quoted) if _plain_text(text) and text not in test_ids]
    found_paths = [re.sub(r"[.,;:]+$", "", address) for pattern in API for address in pattern.findall(readable)]
    api_paths = [each for each in dict.fromkeys(found_paths) if re.search(r"[a-z]", each, re.I) and not re.search(r"\.(?:ts|py|js|md)$", each)]
    return {"texts": texts, "testIds": test_ids, "apiPaths": api_paths}


def what_changed_of(home: Path, app: str, file: str, plan: str | None, readable: str, raw: str) -> dict[str, Any] | None:
    """What moved under one red test, from core (scripts/report/what-moved.mjs run with node, its JSON filter — the
    spec's imports from the pack's test list): None when the run did not look at the product (no
    AQA_PRODUCT_SINCE — any run but test:regression), its app has no source read, or node or core is missing."""
    core = home / "scripts" / "report" / "what-moved.mjs"
    since = os.environ.get("AQA_PRODUCT_SINCE")
    node = shutil.which("node")
    if not since or not node or not core.is_file() or not Path(since).is_file():
        return None
    test = {"id": file, "app": app, "file": file, "needles": needles_of(readable, raw)}
    if plan is not None:
        test["plan"] = plan
    try:
        done = subprocess.run(
            [node, str(core)], input=json.dumps({"home": str(home), "tests": [test]}), capture_output=True, text=True, encoding="utf-8", timeout=120, cwd=home, check=True
        )
        answers = json.loads(done.stdout or "[]")
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    return answers[0].get("moved") if answers else None
