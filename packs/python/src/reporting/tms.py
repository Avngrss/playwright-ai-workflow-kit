"""Case links: what a test's `annotation=` names — the manual cases it automates.

    tms = case_links("checkout")          # the {folder} of the map's case link, once per spec
    @test("TC-101 · …", annotation=tms(101))
    @test("…", annotation=[tms("TC-102"), case_url("https://tms.example.com/cases/103")])

The test list reads them from the source (scripts/pack/python.mjs); the report's links are built from the map's case
link by the reporter.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass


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
