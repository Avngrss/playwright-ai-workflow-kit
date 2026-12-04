"""Whether a failure is the product changing rather than breaking — the TypeScript pack's product-change.ts, read from
facts, never guessed: a request answered 404/405 against the app's own contract (the Docs cell of its API row in
specs/project-map.md §Apps and services), a text the test looked for against the page at the failure (its aria
snapshot: the one Playwright prints under a failed check, or the page's own the `page` fixture keeps as the test's
error context). What it finds becomes the failure's verdict (failure_cause.py); whether a change was intended is
settled by the agent's triage of the run. Only under a test that has been green: a new or changed spec (not committed
yet) cannot see the product change under it, so its failure keeps its usual verdict and names the finding in a note.
"""

from __future__ import annotations

import json
import re
import subprocess
import urllib.request
from pathlib import Path
from typing import Any

from src.setup.map_block import read_map

Finding = dict[str, Any]


def _is_param(segment: str) -> bool:
    return re.fullmatch(r"\{.+\}", segment) is not None


def _segments_of(address: str) -> list[str]:
    return [each for each in address.split("?")[0].split("/") if each]


def _same_segment(template: str, sent: str) -> bool:
    return _is_param(template) or template.lower() == sent.lower()


def _docs_cell_of(app: str) -> str | None:
    """The Docs cell of an app's API row, `.env` names in braces: "{API_BASE_URL}/swagger.json"."""
    found = re.search(r"^## Apps and services\s*$([\s\S]*?)(?=^## |\Z)", read_map() or "", re.M)
    section = found.group(1) if found else ""
    for row in (line for line in section.split("\n") if line.startswith("|")):
        cells = [cell.strip() for cell in row.split("|")[1:]]
        slug, kind, docs = (cells + [""] * 5)[0], (cells + [""] * 5)[2], (cells + [""] * 5)[4]
        if slug == app and re.match(r"api\b", kind, re.I):
            quoted = re.search(r"`([^`]+)`", docs)
            if quoted:
                return quoted.group(1)
            spelled = re.search(r"(?:https?://|\{[A-Z0-9_]+\})\S+", docs)
            return spelled.group(0) if spelled else None
    return None


def docs_of(app: str) -> str | None:
    """The address of an app's contract, its `.env` names filled in — none when the map gives none or a name is unset."""
    from src.setup.platforms import env

    cell = _docs_cell_of(app)
    if not cell:
        return None
    values = env()

    def fill(match: re.Match[str]) -> str:
        value = values.get(match.group(1), "").strip()
        return value.rstrip("/") if value else match.group(0)

    docs = re.sub(r"\{([A-Z0-9_]+)\}", fill, cell)
    return docs if re.fullmatch(r"https?://[^{}\s]+", docs) else None


_contracts: dict[str, list[str] | None] = {}  # memo: each contract's paths, read once a run


def paths_in(docs: str) -> list[str] | None:
    """The contract's paths, read once a run; unreadable (down, not JSON) → none, and the failure keeps its usual verdict."""
    if docs not in _contracts:
        try:
            with urllib.request.urlopen(docs, timeout=5) as response:  # noqa: S310 — the map's own http(s) address
                contract = json.loads(response.read().decode("utf-8"))
            base = str(contract.get("basePath") or "").rstrip("/")
            _contracts[docs] = [f"{base}{each}" for each in (contract.get("paths") or {})]
        except (OSError, ValueError, AttributeError):
            _contracts[docs] = None
    return _contracts[docs]


def _fits(template: str, sent: str) -> bool:
    """The contract path fits the sent one — the API's address may add a prefix the contract leaves out."""
    own = _segments_of(template)
    tail = _segments_of(sent)[-len(own) :] if own else []
    return len(own) == len(tail) and all(_same_segment(segment, tail[i]) for i, segment in enumerate(own))


def _words_of(segments: list[str]) -> set[str]:
    """The words of a path's segments, ids and plural endings left out: "itemsProfile" → item, profile."""
    words: set[str] = set()
    for segment in segments:
        if _is_param(segment) or re.fullmatch(r"(\d+|[\da-f-]{8,})", segment, re.I):
            continue
        for word in re.split(r"[\s_.-]+", re.sub(r"([a-z\d])([A-Z])", r"\1 \2", segment)):
            word = re.sub(r"(?<=\w{3})s$", "", word.lower(), flags=re.A)
            if word:
                words.add(word)
    return words


def _most_like(sent: str, paths: list[str]) -> str | None:
    """The contract path most like the sent one: the same beginning, then most of the same words."""
    sent_segments = _segments_of(sent)
    best: tuple[str, float] | None = None
    for candidate in paths:
        own = _segments_of(candidate)
        offset = max(0, len(sent_segments) - len(own))
        shared = 0
        while shared < len(own) and offset + shared < len(sent_segments) and _same_segment(own[shared], sent_segments[offset + shared]):
            shared += 1
        if not shared:
            continue
        sent_rest = _words_of(sent_segments[offset + shared :])
        own_rest = _words_of(own[shared:])
        union = len(sent_rest | own_rest)
        overlap = len([word for word in sent_rest if word in own_rest]) / union if union else 0
        if overlap < 0.5:
            continue
        score = shared + overlap
        if best is None or score > best[1] or (score == best[1] and len(candidate) < len(best[0])):
            best = (candidate, score)
    return best[0] if best else None


def contract_finding(app: str, message: str) -> Finding | None:
    """A request answered 404 or 405 — a client's call (`/api/… answered 404`) or the page's (`The page's request /api/…
    answered 404`) — checked against the app's contract; none for any other failure."""
    found = re.search(r"(?:^|The page's request )(/\S*) answered 40[45]\b", message, re.M)
    sent = found.group(1) if found else None
    docs = docs_of(app) if sent else None
    if not sent or not docs:
        return None
    paths = paths_in(docs)
    if paths is None:
        return None
    # A path spelled out wins over a template: /api/items/profile, not /api/items/{id}.
    fitting = [each for each in paths if _fits(each, sent)]
    listed = next((each for each in fitting if "{" not in each), fitting[0] if fitting else None)
    finding: Finding = {"path": sent, "docs": docs}
    if listed:
        finding["listed"] = listed
    else:
        similar = _most_like(sent, paths)
        if similar:
            finding["similar"] = similar
    return finding


ROLES = {
    "alert", "button", "cell", "checkbox", "columnheader", "combobox", "dialog", "grid", "heading", "img", "link", "list",
    "listitem", "main", "menu", "menuitem", "navigation", "option", "radio", "region", "row", "rowheader", "tab", "table",
    "tabpanel", "textbox", "tooltip",
}  # fmt: skip


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def _close_to(a: str, b: str, limit: int) -> bool:
    """At most `limit` single-character edits apart."""
    if abs(len(a) - len(b)) > limit:
        return False
    previous = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        current = [i]
        for j in range(1, len(b) + 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (0 if a[i - 1] == b[j - 1] else 1)))
        previous = current
    return previous[len(b)] <= limit


def _digits_of(text: str) -> str:
    return re.sub(r"\D", "", text)


def _nearly(expected: str, shown: str, slips: bool = False) -> bool:
    """The same words but not the same text: another case or spacing — or, with `slips`, a letter or two apart in a
    longer text. Figures never: "25 min" against "17 min" is a value that differs, not a reworded label."""
    return (
        expected != shown
        and _digits_of(expected) == _digits_of(shown)
        and (_plain(expected) == _plain(shown) or (slips and len(expected) >= 10 and _close_to(_plain(expected), _plain(shown), 2)))
    )


def _shown_texts(error_context: str) -> list[str]:
    """The texts the page held at the failure: names in quotes and the text after "text:", "paragraph:" and the like —
    from the error context's page snapshots (its yaml blocks) only, never the error message or the test's own source."""
    snapshot = "\n".join(re.findall(r"```yaml\r?\n([\s\S]*?)```", error_context))
    quoted = re.findall(r'"((?:[^"\\]|\\.)+)"', snapshot)
    after = [re.sub(r'^"|"$', "", text) for text in re.findall(r'^\s*- [\w-]+(?: "[^"]*")?(?: \[[^\]]*\])*: (.+)$', snapshot, re.M)]
    return [*quoted, *after]


def error_context(snapshot: str | None) -> str | None:
    """A page's aria snapshot as Playwright's error context words it: a markdown page with the snapshot's yaml block."""
    return f"# Page snapshot\n\n```yaml\n{snapshot.strip()}\n```\n" if snapshot and snapshot.strip() else None


def screen_finding(message: str, context: str | None = None) -> Finding | None:
    """The page shows, reworded only in case or spacing, the text the test looked for: an expected text against the one
    received; or the name or text in the locator the test waited for, against the page at the failure (a letter or two
    apart also counts there). Anything else — the element simply gone, a figure that differs — stays the cause it was.
    `context` is the error context's text (error_context())."""
    expected = re.search(r'^Expected(?: string)?: "(.+)"$', message, re.M)
    received = re.search(r'^Received(?: string)?: "(.+)"$', message, re.M)
    if expected and received and _nearly(expected.group(1), received.group(1)):
        return {"expected": expected.group(1), "shown": received.group(1)}
    element = re.search(r"^Element: (.+)$", message, re.M)
    if not element or not context:
        return None
    looked = [
        single or double
        for single, double in re.findall(r"'((?:[^'\\]|\\.)+)'|\"((?:[^\"\\]|\\.)+)\"", element.group(1))
        if len(single or double) >= 3 and (single or double) not in ROLES and not re.search(r"[[\]=#>*]", single or double)
    ]
    texts = _shown_texts(context)
    for text in looked:
        if text in texts:
            continue
        shown = next((each for each in texts if _nearly(text, each, True)), None)
        if shown:
            return {"expected": text, "shown": shown}
    return None


def _git(repo: str, *args: str) -> str:
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, encoding="utf-8", check=True, timeout=20).stdout


def _readable_ref(repo: str, ref: str) -> str | None:
    """The ref as git reads it: `origin/HEAD` unset (a clone that never learnt its default) → origin/main, then origin/master."""
    for each in [ref, "origin/main", "origin/master"] if ref == "origin/HEAD" else [ref]:
        try:
            _git(repo, "rev-parse", "--verify", "--quiet", f"{each}^{{commit}}")
            return each
        except (OSError, subprocess.SubprocessError):
            continue
    return None


# How far back a reworded text's commit is looked for.
REWORDED_DAYS = 90


def reworded_in_product(message: str, app: str) -> Finding | None:
    """A text reworded in the product, not a broken page: the expected text is gone from the app's source (its
    `product source:` lines, read at their ref) and the one shown is in it — the commit that took it out named. Anything
    else (both there, neither, no source on this machine) says nothing: the failure stays what it was. No commit of the
    last REWORDED_DAYS days took the expected text out (a test's typo the product never had) → nothing too; the search
    stays in those days, so a long history costs no time."""
    from src.setup.app_wide import product_sources_of

    expected = re.search(r'^Expected(?: string)?: "(.+)"$', message, re.M)
    shown = re.search(r'^Received(?: string)?: "(.+)"$', message, re.M)
    if not expected or not shown or expected.group(1) == shown.group(1):
        return None
    for source in product_sources_of(app):
        ref = _readable_ref(source.repo, source.ref) if Path(source.repo).exists() else None
        if not ref:
            continue
        where = ["--", source.folder] if source.folder else []

        def in_source(text: str, repo: str = source.repo, at: str = ref, folder: list[str] = where) -> bool:
            try:
                _git(repo, "grep", "-q", "-F", text, at, *folder)
                return True
            except (OSError, subprocess.SubprocessError):
                return False

        if in_source(expected.group(1)) or not in_source(shown.group(1)):
            continue
        try:
            commit = _git(source.repo, "log", "-1", f"--since={REWORDED_DAYS} days ago", f"-S{expected.group(1)}", "--format=%h %s", ref, *where).strip() or None
        except (OSError, subprocess.SubprocessError):
            commit = None
        if commit:
            return {"expected": expected.group(1), "shown": shown.group(1), "commit": commit}
    return None


def open_dialog(context: str | None) -> str | None:
    """The dialog open on the page at the failure, from the error context's page snapshot (error_context()): its name,
    or "" for one without a name; None when none was open (or no snapshot). A test stuck waiting while a dialog is open
    often met a step the product added (a new confirmation) — the run's summary reads it so."""
    if not context:
        return None
    snapshot = "\n".join(re.findall(r"```yaml\r?\n([\s\S]*?)```", context))
    found = re.search(r'^\s*- (?:alertdialog|dialog)\b(?: "((?:[^"\\]|\\.)*)")?', snapshot, re.M)
    return (found.group(1) or "") if found else None


def plan_of(file: str, home: Path) -> str | None:
    """The plan a spec implements, when it exists: tests/<api|ui>/<app>/<area>/<feature>/… →
    specs/<app>/<area>/<feature>/<feature>.md; tests/e2e/<app>/<area>/<journey>_e2e_test.py →
    specs/e2e/<app>/<area>/<journey>.md (the journey's kebab name)."""
    parts = file.split("/")
    if len(parts) < 4 or parts[0] != "tests":
        return None
    folders = parts[2:-1]
    if parts[1] == "e2e":
        plan = "/".join(["specs", "e2e", *folders, f"{parts[-1].removesuffix('_e2e_test.py').replace('_', '-')}.md"])
    else:
        plan = "/".join(["specs", *folders, f"{folders[-1]}.md"])
    return plan if (home / plan).is_file() else None
