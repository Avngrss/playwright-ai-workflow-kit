"""Takes every secret of .env out of what a test leaves behind — its trace (trace.zip: the values an action typed, the
page snapshots, request bodies), its text attachments and its report text — before any report copies them. A trace
keeps whatever a test types (a password typed on the test's own page by the `sign_in` step, or by mistake), so the
value is replaced with "[secret]" in every form it can take there: as typed, JSON-escaped, URL- and form-encoded,
inside an HTTP Basic header.

Secrets: every .env value whose name says PASSWORD, SECRET, TOKEN or KEY (at least 4 characters), and every session
token by its shape (a Bearer value, a JWT, Basic credentials — readable_error.py `mask_tokens`).

The plugin scrubs each test's output folder after its teardown (src/reporting/plugin.py) and the report's text when
it is made; the sweep before and after every run scrubs test-results/ and reports/allure/results/ whole.
"""

from __future__ import annotations

import base64
import json
import re
import zipfile
from pathlib import Path
from urllib.parse import quote, quote_plus

from src.reporting.readable_error import mask_tokens
from src.setup.platforms import env

SECRET_NAME = re.compile(r"PASSWORD|SECRET|TOKEN|(^|_)KEY$")
MARK = b"[secret]"
TEXT_FILE = re.compile(r"\.(md|txt|json|jsonl|log|yaml|yml|html|trace|network|stacks)$")


def secret_forms(values: dict[str, str] | None = None) -> list[bytes]:
    """Every secret of .env in every form a trace or a report may hold it, longest first."""
    values = env() if values is None else values
    secrets = [value for name, value in values.items() if SECRET_NAME.search(name) and isinstance(value, str) and len(value) >= 4]
    forms: list[str] = []
    for value in secrets:
        # As typed, JSON-escaped, URL-encoded, form-encoded (a sign-in form's body: "!" → "%21", " " → "+").
        forms += [value, json.dumps(value, ensure_ascii=False)[1:-1], quote(value, safe="-_.!~*'()"), quote_plus(value, safe="*")]
    # HTTP Basic (`api: basic`) sends base64 of "<login>:<password>" — each account's pair (<…>_LOGIN beside <…>_PASSWORD).
    for name, password in values.items():
        login = values.get(name[: -len("PASSWORD")] + "LOGIN") if name.endswith("PASSWORD") else None
        if login and password:
            forms.append(base64.b64encode(f"{login}:{password}".encode()).decode())
    return [form.encode() for form in sorted(set(forms), key=len, reverse=True) if form]


def scrubbed(data: bytes, secrets: list[bytes]) -> bytes | None:
    """The data with every secret and session token replaced, or None when it holds none. Byte for byte (latin-1), so a
    binary or UTF-8 file keeps every other byte as it was."""
    text = data.decode("latin-1")
    masked = mask_tokens(text)
    out = masked.encode("latin-1") if masked != text else data
    changed = masked != text
    for secret in secrets:
        if secret in out:
            out = out.replace(secret, MARK)
            changed = True
    return out if changed else None


def scrubbed_text(text: str, secrets: list[bytes] | None = None) -> str:
    """A text with every .env secret and session token replaced."""
    clean = scrubbed(text.encode("utf-8"), secret_forms() if secrets is None else secrets)
    return clean.decode("utf-8", errors="replace") if clean is not None else text


def scrub_zip(file: Path, secrets: list[bytes]) -> bool:
    """Rewrites a zip with the secrets replaced in the entries that hold one; the others keep their bytes. True when
    it changed."""
    with zipfile.ZipFile(file) as archive:
        entries = [(info, archive.read(info)) for info in archive.infolist()]
    cleaned = [(info, data, scrubbed(data, secrets)) for info, data in entries]
    if all(clean is None for _, _, clean in cleaned):
        return False
    temporary = file.with_name(file.name + ".scrub")
    with zipfile.ZipFile(temporary, "w") as archive:
        for info, data, clean in cleaned:
            if clean is None:
                archive.writestr(info, data, compress_type=info.compress_type)
            else:
                archive.writestr(info, clean, compress_type=zipfile.ZIP_DEFLATED)
    temporary.replace(file)
    return True


def scrub_file(file: Path, secrets: list[bytes]) -> None:
    """A trace (.zip) or a text file with the secrets taken out; a file it cannot read stays as it is."""
    try:
        if file.suffix == ".zip":
            scrub_zip(file, secrets)
        elif TEXT_FILE.search(file.name):
            clean = scrubbed(file.read_bytes(), secrets)
            if clean is not None:
                file.write_bytes(clean)
    except (OSError, zipfile.BadZipFile, ValueError):
        pass


def scrub_folders(root: Path, folders: list[str]) -> None:
    """Every trace and text file under the given folders — at the start and the end of every run, so a run started
    another way or an older run's leftovers never keep a password either."""
    secrets = secret_forms()
    for folder in folders:
        base = root / folder
        if base.is_dir():
            for file in base.rglob("*"):
                if file.is_file():
                    scrub_file(file, secrets)
