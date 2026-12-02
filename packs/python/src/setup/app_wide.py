"""What the app does on its own on any page (specs/project-map.md §App-wide behaviour). For now the page's own load;
the map's ready signs, overlays and test id attribute join it with the pack's pages layer (the kit's next part)."""

from __future__ import annotations

from playwright.sync_api import Page


def app_ready(page: Page) -> None:
    """The page has finished loading — called by Page Objects after navigating."""
    page.wait_for_load_state("domcontentloaded")
