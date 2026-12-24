"""A run's order, its traces and its answer times, where a slip goes unseen: --aqa-shuffle's order (the same seed, the
same order; a serial describe kept whole), the trace's aria snapshots (pytest-playwright's recorder gets them), and a
request's place with its ids folded."""

import sys
import types
from pathlib import Path
from typing import Any

from src.reporting.plugin import shuffled
from src.setup.request_capture import folded_path


class FakeMark:
    kwargs = {"mode": "serial"}


class FakeItem:
    """A collected test as the plugin reads it: its file, its id, its class and the describe marks on it."""

    def __init__(self, file: str, name: str, cls: str | None = None) -> None:
        self.path = Path(file)
        self.nodeid = f"{file}::{cls + '::' if cls else ''}{name}"
        self.cls = type(cls, (), {}) if cls else None
        self.serial = cls

    def iter_markers(self, name: str) -> list[FakeMark]:
        return [FakeMark()] if self.serial and name == "aqa_describe" else []


def test_the_same_seed_gives_the_same_order_and_a_serial_describe_stays_whole():
    items: list[Any] = [FakeItem(f"tests/ui/shop/f{n}_ui_test.py", f"test_{m}") for n in range(4) for m in range(3)]
    items += [FakeItem("tests/ui/shop/flow_ui_test.py", f"test_step_{m}", cls="TestCheckout") for m in range(4)]
    first = shuffled(items, "4242")
    assert [item.nodeid for item in first] == [item.nodeid for item in shuffled(items, "4242")]
    assert sorted(item.nodeid for item in first) == sorted(item.nodeid for item in items)
    assert [item.nodeid for item in first] != [item.nodeid for item in items]
    assert [item.nodeid for item in first] != [item.nodeid for item in shuffled(items, "7")]
    serial = [index for index, item in enumerate(first) if item.serial]
    assert serial == list(range(serial[0], serial[0] + 4)), "a serial describe's tests together"
    assert [first[index].nodeid.rsplit("_", 1)[1] for index in serial] == ["0", "1", "2", "3"], "and in their order"


def test_the_trace_takes_each_steps_aria_snapshot(monkeypatch):
    started: list[dict[str, Any]] = []

    class Tracing:
        def start(self, **options: Any) -> None:
            started.append(options)

    class Context:
        tracing = Tracing()

    class ArtifactsRecorder:
        def on_did_create_browser_context(self, context: Any) -> None:
            context.tracing.start(title="t", screenshots=True, snapshots=True, sources=True)

    module = types.ModuleType("pytest_playwright.pytest_playwright")
    module.ArtifactsRecorder = ArtifactsRecorder  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "pytest_playwright", types.ModuleType("pytest_playwright"))
    monkeypatch.setitem(sys.modules, "pytest_playwright.pytest_playwright", module)
    from src.fixtures.base import record_aria_snapshots

    record_aria_snapshots()
    record_aria_snapshots()
    context = Context()
    ArtifactsRecorder().on_did_create_browser_context(context)
    assert started == [{"title": "t", "screenshots": True, "snapshots": True, "sources": True, "aria_snapshots": True}]
    assert "start" not in vars(context.tracing), "the context's own start comes back"


def test_a_requests_ids_are_folded():
    assert folded_path("/api/orders/1842/items") == "/api/orders/{id}/items"
    assert folded_path("/api/carts/3f2b8c1e-9a4d-4e5f-8b6a-1c2d3e4f5a6b") == "/api/carts/{id}"
    assert folded_path("/api/users/65a1f0c2e4b0d1a2b3c4d5e6") == "/api/users/{id}"
    assert folded_path("/api/reports/sales-summary") == "/api/reports/sales-summary"
    assert folded_path("/api/v2/orders") == "/api/v2/orders"
