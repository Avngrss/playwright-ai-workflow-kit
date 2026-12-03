"""What the report shows, where a slip leaks a secret or names the wrong cause: secrets out of a trace and a text, known
bugs read from specs/known-bugs.md and their three states, a screenshot checkpoint's decisions and words."""

import base64
import json
import zipfile
from pathlib import Path

import pytest
from PIL import Image

from src.reporting.failure_cause import FailureFacts, explain_failure
from src.reporting.secret_scrub import scrub_zip, scrubbed_text, secret_forms
from src.reporting.visual import allowed_pixels, compare, decide, mismatch_message, snapshot_path
from src.setup import known_bugs
from src.setup.known_bugs import known_bug_of

def _part(value: object) -> str:
    raw = value.encode() if isinstance(value, str) else json.dumps(value, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


# A made-up session token, built at run time so no token-shaped string sits in the repository for secret scanners.
JWT = ".".join([_part({"alg": "HS256"}), _part({"sub": "manager@shop"}), _part("signature-here")])
VALUES = {"SHOP_MANAGER_LOGIN": "m@shop.test", "SHOP_MANAGER_PASSWORD": "p@ss word!", "SHOP_URL": "https://shop.test"}


def test_every_form_of_a_secret_and_every_session_token_is_masked():
    secrets = secret_forms(VALUES)
    text = 'typed "p@ss word!" · json "p@ss word!" · url p%40ss%20word! · form p%40ss+word%21 · Basic bUBzaG9wLnRlc3Q6cEBzcyB3b3JkIQ== · Bearer abc.def · ' + JWT
    masked = scrubbed_text(text, secrets)
    assert "p@ss" not in masked and "word" not in masked and JWT not in masked and "abc.def" not in masked
    assert masked.count("[secret]") == 4 and "[token]" in masked
    assert scrubbed_text("https://shop.test/orders", secrets) == "https://shop.test/orders", "an address is not a secret"


def test_a_trace_zip_loses_the_secret_and_keeps_its_other_entries_byte_for_byte(tmp_path: Path):
    trace = tmp_path / "trace.zip"
    picture = bytes(range(256)) * 4
    with zipfile.ZipFile(trace, "w") as archive:
        archive.writestr("trace.trace", '{"action":"fill","value":"p@ss word!"}', compress_type=zipfile.ZIP_DEFLATED)
        archive.writestr("resources/shot.jpeg", picture, compress_type=zipfile.ZIP_STORED)
    assert scrub_zip(trace, secret_forms(VALUES))
    with zipfile.ZipFile(trace) as archive:
        assert archive.read("trace.trace") == b'{"action":"fill","value":"[secret]"}'
        assert archive.read("resources/shot.jpeg") == picture
    assert not scrub_zip(trace, secret_forms(VALUES)), "nothing left to take out: the file is not rewritten"


KNOWN = """# Known bugs

- ticket link: https://tracker.example/issue/{id}

| Test | Layer | Ticket | Fails at step | Since |
|---|---|---|---|---|
| `TC-101` | UI | SHOP-7 | Pay and verify the total | 2026-11-01 |
| Wishlist keeps its items | api | SHOP-9 | Read the wishlist | 2026-11-02 |
"""


@pytest.fixture
def bugs(monkeypatch, tmp_path: Path):
    file = tmp_path / "known-bugs.md"
    file.write_text(KNOWN, encoding="utf-8")
    monkeypatch.setattr(known_bugs, "KNOWN_BUGS_FILE", file)


def test_a_known_bug_row_names_its_test_by_title_or_case_id_and_its_layer(bugs):
    bug = known_bug_of("TC-101 · S2 · Total includes delivery", "ui")
    assert bug is not None and bug.ticket == "SHOP-7" and bug.url == "https://tracker.example/issue/SHOP-7"
    assert known_bug_of("TC-1010 · Another test", "ui") is None, "a case id is matched whole"
    assert known_bug_of("TC-101 · S2 · Total includes delivery", "api") is None, "another layer's test"
    assert known_bug_of("Wishlist keeps its items", "api") is not None


def test_a_known_bug_is_grey_at_its_step_red_elsewhere_and_red_when_it_passes():
    bug = {"ticket": "SHOP-7", "step": "Pay and verify the total"}
    at_step = explain_failure(FailureFacts(message="Total shown\nExpected: 12.50", known_bug=bug, step="Pay and verify the total"))
    elsewhere = explain_failure(FailureFacts(message="Could not click the element within 10 s", known_bug=bug, step="Open the cart"))
    passed = explain_failure(FailureFacts(message="The test passed", known_bug=bug, passed=True))
    assert at_step.cause == "known bug"
    assert elsewhere.cause == "element not found" and "this failure is not it" in (elsewhere.note or "")
    assert passed.cause == "known bug looks fixed"


def _image(color: tuple[int, int, int], size=(40, 30), patch: tuple[int, int, int] | None = None) -> Image.Image:
    image = Image.new("RGBA", size, (*color, 255))
    if patch:
        for x in range(5, 15):
            for y in range(5, 10):
                image.putpixel((x, y), (*patch, 255))
    return image


def test_a_checkpoint_writes_a_missing_baseline_only_when_asked_and_fails_until_approved(tmp_path: Path):
    baseline = tmp_path / "cart-ui-shop-linux.png"
    actual = _image((250, 250, 250))
    assert decide(baseline, None, actual, "none", None, 0).outcome == "fail"
    assert "A snapshot doesn't exist at" in (decide(baseline, None, actual, "none", None, 0).message or "")
    missing = decide(baseline, None, actual, "missing", None, 0)
    assert (missing.outcome, missing.write) == ("fail", True) and (missing.message or "").endswith(", writing actual.")
    assert decide(baseline, None, actual, "changed", None, 0).outcome == "pass"
    cause = explain_failure(FailureFacts(message=missing.message or "")).cause
    assert cause == "screenshot without a baseline"


def test_a_checkpoint_counts_the_changed_pixels_and_says_so_in_playwrights_words(tmp_path: Path):
    expected = _image((250, 250, 250))
    actual = _image((250, 250, 250), patch=(20, 20, 20))
    compared = compare(expected, actual)
    assert compared.count == 50 and compare(expected, expected).count == 0
    message = mismatch_message(compared, expected, actual)
    assert message == "50 pixels (ratio 0.05 of all image pixels) are different."
    assert decide(tmp_path / "b.png", expected, actual, "missing", compared, 0).outcome == "fail"
    assert decide(tmp_path / "b.png", expected, actual, "missing", compared, allowed_pixels(1200, None, 0.05)).outcome == "pass"
    assert decide(tmp_path / "b.png", expected, actual, "changed", compared, 0).write, "the approval run writes the new baseline"
    assert explain_failure(FailureFacts(message=f"Screenshot cart.png — {message}")).cause == "screenshot differs"
    resized = _image((250, 250, 250), size=(40, 31))
    assert mismatch_message(compare(expected, resized), expected, resized) == "Expected an image 40px by 30px, received 40px by 31px."


def test_a_baseline_lives_beside_its_spec_one_per_project_and_os():
    spec = "tests/ui/shop/orders/cart/cart_visual_ui_test.py"
    assert snapshot_path(spec, "cart-empty.png", "ui:shop", "win32").as_posix() == "tests/ui/shop/orders/cart/__screenshots__/cart-empty-ui-shop-win32.png"
