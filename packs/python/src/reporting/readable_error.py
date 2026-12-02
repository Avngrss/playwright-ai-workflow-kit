"""Turns a raw Python Playwright or pytest error into what a reader of the report needs — the same sentences as the
TypeScript pack's readable-error.ts: what was checked, what was expected, what happened, where. The full call log
stays in pytest's own output and the trace.

Python names Playwright's methods `Locator.click`, `Page.goto`, `APIRequestContext.get`, prints a check as
`Expected value:` / `Actual value:`, and a failed `assert` with pytest's comparison below its message.
"""

from __future__ import annotations

import base64
import binascii
import json
import re

SECRET_PARAMS = re.compile(r"([?&#](?:code|state|session_state|nonce|token|access_token|id_token|refresh_token|password)=)[^&#\s'\"]+", re.I)
ANSI = re.compile(r"\x1b\[[0-9;]*m")
MAX_VALUE_LENGTH = 200

ACTION_TIMEOUT = {
    "click": "Could not click the element",
    "dblclick": "Could not double-click the element",
    "fill": "Could not type into the element",
    "check": "Could not tick the element",
    "uncheck": "Could not untick the element",
    "hover": "Could not hover the element",
    "select_option": "Could not select in the element",
    "press": "Could not press a key in the element",
    "press_sequentially": "Could not type into the element",
    "clear": "Could not clear the element",
    "focus": "Could not focus the element",
    "tap": "Could not tap the element",
    "set_checked": "Could not tick or untick the element",
    "set_input_files": "Could not attach a file to the element",
    "drag_to": "Could not drag the element",
    "scroll_into_view_if_needed": "Could not scroll to the element",
    "text_content": "Could not read the text of the element",
    "inner_text": "Could not read the text of the element",
    "inner_html": "Could not read the element",
    "input_value": "Could not read the value of the element",
    "get_attribute": "Could not read an attribute of the element",
    "wait_for": "The element did not appear",
    "goto": "The page did not open",
}

BEARER = re.compile(r"(\bBearer\s+)[A-Za-z0-9\-._~+/]+=*", re.I)
JWT = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")
BASIC = re.compile(r"(\bBasic\s+)([A-Za-z0-9+/]{4,}={0,2})", re.I)


def _seconds(ms: str) -> str:
    return f"{int(ms) / 1000:g} s"


def _is_credentials(value: str) -> bool:
    try:
        decoded = base64.b64decode(value + "=" * (-len(value) % 4)).decode("latin-1")
    except (binascii.Error, ValueError):
        return False
    return re.fullmatch(r"[\x20-\x7e]+:[\x20-\x7e]*", decoded) is not None


def mask_tokens(text: str) -> str:
    """The text with every session token — a Bearer value, a JWT, Basic credentials — replaced."""
    text = BEARER.sub(r"\1[token]", text)
    text = JWT.sub("[token]", text)
    return BASIC.sub(lambda m: f"{m.group(1)}[token]" if _is_credentials(m.group(2)) else m.group(0), text)


def mask_secrets(text: str) -> str:
    return mask_tokens(SECRET_PARAMS.sub(r"\1***", text))


def _shape_of(value: str) -> str:
    """A long received object/array → its shape, not its data."""
    try:
        parsed = json.loads(value)
        if isinstance(parsed, list):
            return f"{len(parsed)} item{'' if len(parsed) == 1 else 's'}"
        if isinstance(parsed, dict):
            return f"object with fields: {', '.join(parsed)}"
    except ValueError:
        pass
    return f"{value[:MAX_VALUE_LENGTH]} …"


def _call_log_facts(message: str) -> list[str]:
    """What the call log knows that the message does not: the element waited for, the request sent."""
    parts = re.split(r"\n\s*Call log:", message, maxsplit=1)
    log = parts[1] if len(parts) > 1 else ""
    log = re.split(r"\n\s*Aria snapshot:", log, maxsplit=1)[0]
    element = re.search(r"waiting for (.+)$", log, re.M)
    request = re.search(r"→ (GET|POST|PUT|PATCH|DELETE) (\S+)", log)
    facts = []
    if element:
        facts.append("Element: " + re.sub(r" to be (?:visible|hidden|attached|detached)$", "", element.group(1)).strip())
    if request:
        facts.append(f"Request: {request.group(1)} {request.group(2)}")
    return facts


def _plain_headline(text: str) -> str:
    """Playwright's code-form headlines → plain sentences."""
    text = re.sub(
        r"^(?:TimeoutError: )?(?:Locator|Page|Frame)\.(\w+): Timeout (\d+)ms exceeded\.?",
        lambda m: f"{ACTION_TIMEOUT.get(m.group(1), f'{m.group(1)} did not finish')} within {_seconds(m.group(2))}",
        text,
        count=1,
        flags=re.M,
    )
    text = re.sub(r"^(?:\w+Error: )?APIRequestContext\.\w+: connect ECONNREFUSED (\S+)", r"Could not reach \1: connection refused", text, flags=re.M)
    text = re.sub(r"^(?:\w+Error: )?APIRequestContext\.\w+: getaddrinfo ENOTFOUND (\S+)", r"Could not reach \1: host not found", text, flags=re.M)
    return re.sub(r"^(?:\w+Error: )?APIRequestContext\.\w+: Timeout (\d+)ms exceeded\.?", lambda m: f"No answer within {_seconds(m.group(1))}", text, flags=re.M)


def readable_message(message: str) -> str:
    """The raw error → the message without the call log, masked, tidy: `Expected:` / `Received:` as the TypeScript
    report words them; an element not found reads "Received: not found on the page"."""
    raw = ANSI.sub("", message)
    text = re.split(r"\n\s*(?:Call log|Aria snapshot):", raw, maxsplit=1)[0]
    text = _plain_headline(re.sub(r"^(?:AssertionError|Error):\s*", "", text))
    not_found = re.search(r"^Error: element\(s\) not found\s*$", text, re.M) is not None
    if not_found:
        text = re.sub(r"^Actual value: None\s*\n?", "", text, flags=re.M)
        text = re.sub(r"^Error: element\(s\) not found\s*$", "Received: not found on the page", text, flags=re.M)
    text = re.sub(r"^Expected (?:value|pattern|substring|string|values|patterns)?:\s?", "Expected: ", text, flags=re.M)
    text = re.sub(r"^Actual value:\s?", "Received: ", text, flags=re.M)
    text = re.sub(r"[ \t]+$", "", text, flags=re.M)
    text = re.sub(r"^(Received:\s+)(.{200,})$", lambda m: m.group(1) + _shape_of(m.group(2)), text, flags=re.M)
    facts = [fact for fact in _call_log_facts(raw) if not (fact.startswith("Element:") and re.search(r"^(?:Locator|Expected)\b", text, re.M))]
    if facts:
        text += "\n" + "\n".join(facts)
    text = mask_secrets(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    text = re.sub(r"\n\n(?=(?:Expected|Received|Waited|Element|Request)\b)", "\n", text)
    return text.strip()


def missed_locator(message: str) -> str | None:
    """The locator a failure could not find, as Playwright names it (`get_by_role("button", name="Save")`)."""
    text = ANSI.sub("", message)
    for pattern in (r"strict mode violation: (.+?) resolved to \d+ elements", r"^Locator: (.+)$", r"^Element: (.+)$", r"waiting for (.+)$"):
        found = re.search(pattern, text, re.M)
        if found:
            cleaned = re.sub(r" to be (?:visible|hidden|attached|detached|enabled|editable|checked)$", "", found.group(1)).strip()
            return cleaned or None
    return None


def headline(message: str) -> str:
    """First line only — what a failed step shows."""
    return readable_message(message).split("\n", 1)[0]
