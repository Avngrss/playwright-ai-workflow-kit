"""Opt-in (`AQA_SKIP_IPV6_LOOKUP=true` in .env): Playwright waits for both an IPv6 and an IPv4 lookup before each new
connection, and a DNS server that is slow to answer IPv6 for an IPv4-only stand (seen: ~11 s) makes every first
request time out. Skipping the IPv6 lookup leaves IPv4 only. Off by default — a stand with an IPv6 address needs it.

Python Playwright's requests are made by its Node driver, not by Python: the same patch as the TypeScript pack's is
handed to that Node process (NODE_OPTIONS --require), before Playwright starts.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

from src.setup.platforms import env

PATCH = """const dns = require("node:dns");
const lookup = dns.promises.lookup.bind(dns.promises);
dns.promises.lookup = (host, options = {}) =>
  options.family === 6 ? Promise.reject(Object.assign(new Error(`IPv6 lookup skipped for ${host}`), { code: "ENOTFOUND" })) : lookup(host, options);
"""


def skip_ipv6_lookup_when_asked() -> None:
    if env().get("AQA_SKIP_IPV6_LOOKUP") != "true":
        return
    script = Path(tempfile.gettempdir()) / "aqa-skip-ipv6-lookup.cjs"
    if not script.is_file() or script.read_text(encoding="utf-8") != PATCH:
        script.write_text(PATCH, encoding="utf-8")
    option = f'--require "{script.as_posix()}"'
    if option not in os.environ.get("NODE_OPTIONS", ""):
        os.environ["NODE_OPTIONS"] = f"{os.environ.get('NODE_OPTIONS', '')} {option}".strip()
