"""A visual checkpoint — the TypeScript pack's `toHaveScreenshot`, which Python Playwright lacks:

    expect_screenshot(page, "cart-empty.png", mask=[cart_page.delivery_date])
    expect_screenshot(cart_page.summary, "cart-summary.png", max_diff_pixel_ratio=0.01)

A stable shot first — screenshots (animations off, caret hidden) until two in a row are the same, or one already
matches the baseline — then compared with the approved baseline, pixel by pixel (pixelmatch, threshold 0.2 as
Playwright's). Baselines live beside the spec, one per project and OS (the browsers' fonts differ):
`<spec folder>/__screenshots__/<name>-<project>-<os>.png`. The run's `--update-snapshots` decides what is written:

    missing (default on a machine)  a missing baseline is written, and the test fails once: a person looks at it
    none    (default in CI)         nothing is written
    changed (the flag alone) / all  a missing or differing baseline is written and the test passes — the approval run

The failure's words are Playwright's, so the report reads the same causes: "A snapshot doesn't exist at …",
"N pixels (ratio R of all image pixels) are different.", "Expected an image Wpx by Hpx, received …". The expected,
actual and diff images go to the test's output folder and the report.
"""

from __future__ import annotations

import io
import math
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

from src.logging.safe_logger import safe_logger
from src.reporting.notes import attach_file
from src.reporting.steps import check_deadline, current
from src.setup.map_block import ROOT

if TYPE_CHECKING:
    from PIL.Image import Image

THRESHOLD = 0.2
STABLE_TIMEOUT_MS = 10_000
MODES = ("missing", "none", "changed", "all")


def _sanitized(text: str) -> str:
    """A name as Playwright puts it in a file path: `ui:shop` → `ui-shop`."""
    return re.sub(r"[\x00-\x2c\x2e-\x2f\x3a-\x40\x5b-\x60\x7b-\x7f]+", "-", text).strip("-")


def snapshot_path(spec: str, name: str, project: str | None, platform: str = sys.platform) -> Path:
    """`<spec folder>/__screenshots__/<name>-<project>-<os>.png`."""
    stem = re.sub(r"\.png$", "", name)
    parts = [stem, *([_sanitized(project)] if project else []), platform]
    return Path(spec).parent / "__screenshots__" / f"{'-'.join(parts)}.png"


@dataclass
class Compared:
    """Two images compared: the pixels that differ (by pixelmatch), and the diff image."""

    count: int
    total: int
    size_differs: bool
    diff: Image | None


def _load(data: bytes) -> Image:
    from PIL import Image as PilImage

    return PilImage.open(io.BytesIO(data)).convert("RGBA")


def compare(expected: Image, actual: Image, threshold: float = THRESHOLD) -> Compared:
    """Pixel by pixel; only the box where the images differ is run through pixelmatch (2 px around it for its
    anti-aliasing reading), so a large page with a small change compares fast."""
    from PIL import Image as PilImage
    from PIL import ImageChops
    from pixelmatch.contrib.PIL import pixelmatch

    total = expected.width * expected.height
    if expected.size != actual.size:
        return Compared(count=total, total=total, size_differs=True, diff=None)
    box = ImageChops.difference(expected, actual).getbbox(alpha_only=False)
    if box is None:
        return Compared(count=0, total=total, size_differs=False, diff=None)
    left, top, right, bottom = max(0, box[0] - 2), max(0, box[1] - 2), min(expected.width, box[2] + 2), min(expected.height, box[3] + 2)
    region = (left, top, right, bottom)
    marked = PilImage.new("RGBA", (right - left, bottom - top))
    count = pixelmatch(expected.crop(region), actual.crop(region), output=marked, threshold=threshold)
    diff = PilImage.blend(expected.convert("L").convert("RGBA"), PilImage.new("RGBA", expected.size, (255, 255, 255, 255)), 0.9)
    diff.paste(marked, (left, top))
    return Compared(count=count, total=total, size_differs=False, diff=diff)


def allowed_pixels(total: int, max_diff_pixels: int | None, max_diff_pixel_ratio: float | None) -> int:
    """How many differing pixels pass: the lower of the two limits given, none when neither is."""
    limits = [limit for limit in (max_diff_pixels, None if max_diff_pixel_ratio is None else int(total * max_diff_pixel_ratio)) if limit is not None]
    return min(limits) if limits else 0


def mismatch_message(compared: Compared, expected: Image, actual: Image) -> str | None:
    """Playwright's words for a screenshot that differs, or None when it matches."""
    if compared.size_differs:
        return f"Expected an image {expected.width}px by {expected.height}px, received {actual.width}px by {actual.height}px."
    if compared.count == 0:
        return None
    ratio = math.ceil(compared.count / compared.total * 100) / 100
    return f"{compared.count} pixels (ratio {ratio:.2f} of all image pixels) are different."


@dataclass
class Decision:
    """What a checkpoint does: `pass`, or `fail` with Playwright's message; `write` — the baseline is (re)written."""

    outcome: str
    message: str | None = None
    write: bool = False


def decide(baseline: Path, expected: Image | None, actual: Image, mode: str, compared: Compared | None, allowed: int) -> Decision:
    """The checkpoint's outcome for the run's --update-snapshots `mode` — a missing baseline, a match, a difference."""
    if expected is None:
        writes = mode != "none"
        message = f"A snapshot doesn't exist at {_from_home(baseline)}{', writing actual.' if writes else '.'}"
        return Decision("pass" if mode in ("changed", "all") else "fail", message, writes)
    assert compared is not None
    differs = compared.size_differs or compared.count > allowed
    if not differs:
        return Decision("pass", write=mode == "all" and compared.count > 0)
    if mode in ("changed", "all"):
        return Decision("pass", f"{_from_home(baseline)} is re-generated, writing actual.", True)
    return Decision("fail", mismatch_message(compared, expected, actual))


def _shot(target: Any, mask: list[Any], full_page: bool, timeout_ms: float) -> bytes:
    options: dict[str, Any] = {"animations": "disabled", "caret": "hide", "scale": "css", "mask": mask, "timeout": timeout_ms}
    if full_page and hasattr(target, "goto"):
        options["full_page"] = True
    return target.screenshot(**options)


def expect_screenshot(
    target: Any,
    name: str,
    *,
    mask: list[Any] | None = None,
    max_diff_pixels: int | None = None,
    max_diff_pixel_ratio: float | None = None,
    threshold: float = THRESHOLD,
    full_page: bool = False,
    timeout_ms: float = STABLE_TIMEOUT_MS,
) -> None:
    """The page or element looks as its approved baseline `name` (`"cart-empty.png"`); a failure says by how much."""
    state = current()
    spec = state.spec if state and state.spec else str(Path.cwd() / "spec")
    baseline = snapshot_path(spec, name, state.project if state else None)
    mode = state.update_snapshots if state else "missing"
    expected = _load(baseline.read_bytes()) if baseline.is_file() else None
    deadline = time.monotonic() + timeout_ms / 1000
    previous: Image | None = None
    while True:
        check_deadline()
        actual = _load(_shot(target, mask or [], full_page, max(1.0, (deadline - time.monotonic()) * 1000)))
        if expected is not None:
            early = compare(expected, actual, threshold)
            if not early.size_differs and early.count <= allowed_pixels(early.total, max_diff_pixels, max_diff_pixel_ratio):
                return
        if previous is not None and previous.size == actual.size and previous.tobytes() == actual.tobytes():
            break
        if time.monotonic() > deadline:
            raise AssertionError(f"Screenshot {name}: Timeout {timeout_ms:g}ms exceeded — failed to take two consecutive stable screenshots.")
        previous = actual
        time.sleep(0.1)
    compared = compare(expected, actual, threshold) if expected is not None else None
    decision = decide(baseline, expected, actual, mode, compared, allowed_pixels(actual.width * actual.height, max_diff_pixels, max_diff_pixel_ratio))
    stem = re.sub(r"\.png$", "", name)
    output = Path(state.output_dir) if state and state.output_dir else Path.cwd() / "test-results"
    if decision.write:
        baseline.parent.mkdir(parents=True, exist_ok=True)
        actual.save(baseline)
    if decision.outcome == "pass":
        if decision.message:
            safe_logger.info(decision.message)
        return
    output.mkdir(parents=True, exist_ok=True)
    saved = {"actual": output / f"{stem}-actual.png"}
    actual.save(saved["actual"])
    if expected is not None:
        saved["expected"] = output / f"{stem}-expected.png"
        expected.save(saved["expected"])
    if compared is not None and compared.diff is not None:
        saved["diff"] = output / f"{stem}-diff.png"
        compared.diff.save(saved["diff"])
    for kind, file in saved.items():
        attach_file(f"{stem}-{kind}", str(file))
    lines = [decision.message or "", "", f"Expected: {_from_home(baseline)}", f"Received: {_from_home(saved['actual'])}"]
    if "diff" in saved:
        lines.append(f"Diff: {_from_home(saved['diff'])}")
    raise AssertionError(f"Screenshot {name} — " + "\n".join(lines))


def _from_home(file: Path) -> str:
    try:
        return file.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return file.as_posix()
