"""Report tree — the TypeScript pack's report-tree.ts: four levels, so a large suite stays navigable:

    <Platform> › <Area> › <Feature> › API | UI › <test>              (the plan spells the area and feature)
    <Platform> › Smoke · is the stand alive › Stand | Sign-in › <test>   (the template's stand and account checks)
    <Platform> › Smoke · is the stand alive › <Area> › <Feature> › <test>   (a feature's smoke test, in a smoke run)
    <Platform> › User journeys (E2E) › <Area> › <test>

Derived from where the spec lives (the folder scheme the gate enforces) and written by the reporter (allure_post.py),
so a test that fails before its body still lands in its place. The labels are Allure's epic / feature / story / layer
(allurerc.mjs groups by them); a test's Severity comes from its plan scenario, never from the test.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SMOKE = "Smoke · is the stand alive"
SEVERITY = {"Critical": "critical", "Major": "normal", "Minor": "minor"}


def _humanize(slug: str) -> str:
    words = slug.replace("-", " ")
    return words[:1].upper() + words[1:]


def _plan_title(*plan_path: str) -> str | None:
    """"# Header — Global search (…)" in the feature's plan → "Header › Global search"."""
    file = ROOT.joinpath("specs", *plan_path)
    if not file.is_file():
        return None
    heading = file.read_text(encoding="utf-8").splitlines()[:1]
    title = re.sub(r"\s*\(.*\)\s*$", "", re.sub(r"^#\s*", "", heading[0] if heading else "")).strip()
    return re.sub(r"\s+—\s+", " › ", title) if title else None


def _area_title(platform: str, area: str) -> str:
    """The area's name as its plans spell it ("Account"); falls back to the folder name."""
    folder = ROOT / "specs" / platform / area
    for feature in sorted(each.name for each in folder.iterdir()) if folder.is_dir() else []:
        title = _plan_title(platform, area, feature, f"{feature}.md")
        if title and " › " in title:
            return title.split(" › ")[0]
    return _humanize(area)


def epic_of(platform: str) -> str:
    """The app as the tree names it: short words are acronyms — crm → CRM, order-desk → Order Desk."""
    return " ".join(word.upper() if len(word) <= 3 else word[:1].upper() + word[1:] for word in platform.split("-"))


def _parts(file: str) -> list[str]:
    parts = file.split("/")
    return parts[parts.index("tests") + 1 :] if "tests" in parts else []


def _journey(name: str) -> str:
    """A journey spec's file → its plan's name: `order_paid_e2e_test.py` → `order-paid`."""
    return name.removesuffix("_e2e_test.py").replace("_", "-")


def grouping_of(file: str, app: str | None = None, tags: list[str] | None = None, smoke_run: bool = False) -> dict[str, str]:
    """The test's place in the tree: `epic`, `feature`, `story` and, for a feature's tests, `layer` (API / UI)."""
    parts = _parts(file)
    if not parts:
        return {}
    layer, platform, area, feature = (parts + [""] * 4)[:4]
    if layer == "smoke":
        # stand_smoke_test.py and sign_in_smoke_test.py, the template's — each runs once per app, under the app of its project.
        place = {"feature": SMOKE, "story": "Stand" if platform.startswith("stand_smoke") else "Sign-in"}
        return {"epic": epic_of(app), **place} if app and app != "default" else place
    epic = epic_of(platform)
    if layer == "e2e":
        return {"epic": epic, "feature": "User journeys (E2E)", "story": _area_title(platform, area)}
    planned = _plan_title(platform, area, feature, f"{feature}.md")
    feature_title = " › ".join(planned.split(" › ")[1:]) if planned and " › " in planned else _humanize(feature)
    if smoke_run and "@smoke" in (tags or []):
        return {"epic": epic, "feature": SMOKE, "story": f"{_area_title(platform, area)} › {feature_title}", "layer": layer.upper()}
    return {"epic": epic, "feature": _area_title(platform, area), "story": feature_title, "layer": layer.upper()}


def severity_from_plan(file: str, title: str | None) -> str | None:
    """The case's Severity as its plan states it — the scenario whose heading is the test's title (`### 2. TC-101 · S2 ·
    <what it proves>` ↔ test "TC-101 · S2 · <what it proves>"), its `Severity:` line: Critical → critical, Major → normal,
    Minor → minor. A journey's plan is its own: tests/e2e/<app>/<area>/<name>_e2e_test.py ↔ specs/e2e/<app>/<area>/<name>.md."""
    if not title:
        return None
    layer, platform, area, feature = (_parts(file) + [""] * 4)[:4]
    if not feature or layer == "smoke":
        return None
    plan = ROOT / "specs" / "e2e" / platform / area / f"{_journey(feature)}.md" if layer == "e2e" else ROOT / "specs" / platform / area / feature / f"{feature}.md"
    if not plan.is_file():
        return None
    blocks = re.split(r"^### ", plan.read_text(encoding="utf-8").replace("\r\n", "\n"), flags=re.M)[1:]
    block = next((text for text in blocks if re.sub(r"^\d+\.\s*", "", text.split("\n", 1)[0]).strip() == title.strip()), None)
    found = re.search(r"Severity:\s*(Critical|Major|Minor)\b", block) if block else None
    return SEVERITY[found.group(1)] if found else None


def severity_of(file: str, title: str | None, tags: list[str]) -> str | None:
    """A test's severity in the report: from its plan; else the tag decides (smoke critical, regression normal)."""
    planned = severity_from_plan(file, title)
    if planned:
        return planned
    if "@smoke" in tags:
        return "critical"
    if "@regression" in tags:
        return "normal"
    return None


def report_labels(file: str, tags: list[str], platform: str | None = None, title: str | None = None, smoke_run: bool = False) -> list[dict[str, str]]:
    """The labels a test gets in the report: its place in the tree, its severity and — from its project — its app: a
    `platform` label (each app's own report is filtered by it, allurerc.mjs) and the app as a tag."""
    found = {**grouping_of(file, platform, tags, smoke_run), "severity": severity_of(file, title, tags)}
    labels = [{"name": name, "value": value} for name, value in found.items() if value]
    if not platform:
        return labels
    return [*labels, {"name": "platform", "value": platform}, *([] if platform == "default" else [{"name": "tag", "value": platform}])]
