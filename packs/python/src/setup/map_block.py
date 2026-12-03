"""specs/project-map.md and its fenced blocks (```auth, ```app-wide) — one `key: value` per line, a repeated key keeps
every value in order, `#` lines are comments. One block per app (each says `platform: <slug>`)."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAP_FILE = ROOT / "specs" / "project-map.md"


def read_map() -> str | None:
    """The map's text, or None before the map exists."""
    return MAP_FILE.read_text(encoding="utf-8").replace("\r\n", "\n") if MAP_FILE.is_file() else None


def read_map_blocks(name: str) -> list[dict[str, list[str]]]:
    """Every fenced block of a kind as `key → values`."""
    blocks: list[dict[str, list[str]]] = []
    for match in re.finditer(r"```" + re.escape(name) + r"\n([\s\S]*?)```", read_map() or ""):
        entries: dict[str, list[str]] = {}
        for line in (each.strip() for each in match.group(1).split("\n")):
            if not line or line.startswith("#") or ":" not in line:
                continue
            key, value = line.split(":", 1)
            entries.setdefault(key.strip(), []).append(value.strip())
        blocks.append(entries)
    return blocks


def read_map_block(name: str, platform: str | None = None) -> dict[str, list[str]] | None:
    """The block of a kind that belongs to `platform`, else the one without a `platform:` line."""
    blocks = read_map_blocks(name)
    own = next((block for block in blocks if platform is not None and block.get("platform", [None])[0] == platform), None)
    return own or next((block for block in blocks if "platform" not in block), None)
