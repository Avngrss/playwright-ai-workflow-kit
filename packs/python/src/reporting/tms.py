"""Case links: what a test's `annotation=` names — the manual cases it automates.

    tms = case_links("checkout")          # the {folder} of the map's case link, once per spec
    @test("TC-101 · …", annotation=tms(101))
    @test("…", annotation=[tms("TC-102"), case_url("https://tms.example.com/cases/103")])

The test list reads them from the source (scripts/pack/python.mjs); the report's links are built from the map's case
link by the reporter (`url_of`, the TypeScript pack's caseLinksOf): specs/project-map.md §Test cases (TMS)
`- case link <app>: <URL with {id}>` (and `{folder}` when the TMS needs it).
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass

from src.setup.map_block import read_map


@dataclass(frozen=True)
class CaseLink:
    """One case a test links: as written (`101`, `TC-101`, or a URL), the spec's folder, the URL when spelled out."""

    written: str
    folder: str | None = None
    url: str | None = None


def case_links(folder: str | int | None = None) -> Callable[[int | str], CaseLink]:
    """The spec's case-link helper: `tms = case_links("checkout")`, then `tms(101)` per test."""

    def tms(case: int | str) -> CaseLink:
        return CaseLink(written=str(case), folder=None if folder is None else str(folder))

    return tms


def case_url(url: str) -> CaseLink:
    """A case linked by its URL, spelled out."""
    return CaseLink(written=url, url=url)


# A spec that gives no folder links with this one.
tms = case_links()


def url_of(app: str, case: CaseLink) -> str | None:
    """The case's address in the report: spelled out, or the map's case link of the app (the line with no app as the
    fallback) with the case's number — "TC-101", "PROJ-T101", "C101" and 101 name the same case. None when the map has
    no case link or it needs a folder the spec does not give (the gate's case-link rule says so)."""
    if case.url:
        return case.url
    lines = re.findall(r"^- case link(?: ([a-z0-9-]+))?:[ \t]*(\S+)", read_map() or "", re.M)
    template = next((url for owner, url in lines if owner == app), None) or next((url for owner, url in lines if not owner), None)
    if not template or ("{folder}" in template and case.folder is None):
        return None
    number = re.sub(r"^(?:[A-Z][A-Z0-9]*-[A-Z]*|(?!S\d)[A-Z]+)(?=\d)", "", case.written)
    return template.replace("{folder}", str(case.folder)).replace("{id}", number)
