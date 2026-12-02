"""The kit's pytest plugin (registered by the root conftest.py): the kit's markers and its selection by tag.

    pytest -m "regression and not flaky"              tags as markers (`@cross-browser` → cross_browser)
    pytest --aqa-tags="@smoke|Checkout"               a regex on a test's tags and title, as Playwright's --grep
    pytest --aqa-exclude="@flaky|@wip"                the same, leaving the matching tests out

Give them with `=`: pytest reads a separate argument starting with @ as a file of arguments.

The run summary, projects, locks, retries and the readable failure text join it in the kit's next parts.
"""

from __future__ import annotations

import re

import pytest

from src.reporting import tags

MARKERS = {
    "aqa_test": "aqa_test(title, tags, cases, locks, declared): the kit's @test",
    "aqa_describe": "aqa_describe(title, tags, locks, mode): the kit's @describe / describe_tags",
    "aqa_use": "aqa_use(role, session): the kit's @use",
    "allure_label": "allure_label(value, label_type): an Allure label (allure-pytest's own when installed)",
    "allure_display_name": "allure_display_name(title): the test's title in Allure (allure-pytest's own when installed)",
}


def pytest_addoption(parser: pytest.Parser) -> None:
    group = parser.getgroup("aqa", "the kit's selection")
    group.addoption("--aqa-tags", action="append", default=[], help="run only the tests whose tags or title match this regex")
    group.addoption("--aqa-exclude", action="append", default=[], help="leave out the tests whose tags or title match this regex")


def pytest_configure(config: pytest.Config) -> None:
    registered = {line.split(":")[0].split("(")[0].strip() for line in config.getini("markers")}
    for name, text in MARKERS.items():
        if name not in registered:
            config.addinivalue_line("markers", text)
    tags.bind(config)


def tags_and_title(item: pytest.Item) -> str:
    """A test's tags and title in one text, as the selection reads them."""
    own = item.get_closest_marker("aqa_test")
    words = [mark.kwargs.get("tags", []) for mark in item.iter_markers("aqa_describe")]
    found = [tag for group in words for tag in group]
    if own:
        found += own.kwargs.get("tags", [])
    title = own.kwargs.get("title", item.name) if own else item.name
    return " ".join([*found, title])


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    wanted = [re.compile(each) for each in config.getoption("aqa_tags")]
    unwanted = [re.compile(each) for each in config.getoption("aqa_exclude")]
    if not wanted and not unwanted:
        return
    kept, left = [], []
    for item in items:
        text = tags_and_title(item)
        keep = (not wanted or any(each.search(text) for each in wanted)) and not any(each.search(text) for each in unwanted)
        (kept if keep else left).append(item)
    if left:
        config.hook.pytest_deselected(items=left)
        items[:] = kept
