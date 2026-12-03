"""A tag (`@regression`, `@cross-browser`) as a pytest marker, so `pytest -m regression` selects what the tag does.

pytest's -m expressions take identifiers only: a tag's marker is its name without the @, every other character an
underscore (`@cross-browser` → `cross_browser`). The plugin's own `--aqa-tags` / `--aqa-exclude` read the tags as
written. Each marker is registered with pytest the first time a tag is used, so a strict marker run never refuses it.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence

import pytest

# The kit's tags, registered up front so `pytest --markers` lists them.
KIT_TAGS = ("@smoke", "@regression", "@flaky", "@wip", "@visual", "@cross-browser", "@responsive")

_config: pytest.Config | None = None
_registered: set[str] = set()


def marker_name(tag: str) -> str:
    """`@cross-browser` → `cross_browser`."""
    return re.sub(r"\W", "_", tag.lstrip("@")).lower()


def tags_of(value: str | Sequence[str] | None) -> list[str]:
    """A `tag=` value as a list of tags, lower-case."""
    if value is None:
        return []
    items = [value] if isinstance(value, str) else list(value)
    return [item.lower() for item in items]


def register(tag: str, config: pytest.Config | None = None) -> str:
    """Registers a tag's marker with pytest (once) and returns its name."""
    name = marker_name(tag)
    config = config or _config
    if config is not None and name not in _registered:
        config.addinivalue_line("markers", f"{name}: the tests tagged {tag}")
        _registered.add(name)
    return name


def bind(config: pytest.Config) -> None:
    """The plugin hands pytest's config over at configure time; the kit's tags are registered then."""
    global _config  # memo: the config of the one pytest run this process makes
    _config = config
    _registered.clear()
    for tag in KIT_TAGS:
        register(tag, config)


def tag_marks(tags: Iterable[str]) -> list[pytest.MarkDecorator]:
    """One marker per tag, plus its Allure tag label (the tag as written)."""
    marks: list[pytest.MarkDecorator] = []
    for tag in tags:
        marks.append(getattr(pytest.mark, register(tag)))
        marks.append(pytest.mark.allure_label(tag, label_type="tag"))
    return marks
