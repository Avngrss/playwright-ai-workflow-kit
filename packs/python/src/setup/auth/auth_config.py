"""An app's ```auth block (specs/project-map.md §Auth) as far as the sign-in smoke reads it: set up or not, its roles,
its web and API sign-in modes. The sign-in itself (forms, tokens, sessions, locks) joins it with the pack's fixtures
(the kit's next part)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from src.setup.map_block import read_map_block
from src.setup.platforms import default_platform

SINGLE_ACCOUNT = "user"


@dataclass
class AuthConfig:
    configured: bool
    roles: list[str] = field(default_factory=list)
    default_role: str = "none"
    ui_mode: str = "none"
    api_mode: str = "none"
    members_only: str | None = None


def auth_config(platform: str | None = None) -> AuthConfig:
    entries = read_map_block("auth", platform or default_platform())
    if entries is None:
        return AuthConfig(configured=False)

    def one(key: str) -> str | None:
        return entries.get(key, [None])[0]

    listed = [role.strip() for role in (one("roles") or "").split(",") if role.strip()]
    signs_in = any(mode is not None and mode != "none" for mode in (one("ui"), one("api")))
    own = re.compile(r"^(login|password|key) (?!(?:url|body|format|header|prefix)$)([a-z0-9-]+)$")
    accounts = [found.group(2) for key in entries if (found := own.match(key))]
    base = listed or ([SINGLE_ACCOUNT] if signs_in else [])
    roles = base + [role for role in dict.fromkeys(accounts) if role not in base]
    ui = one("ui")
    return AuthConfig(
        configured=True,
        roles=roles,
        default_role=one("default role") or (roles[0] if roles else "none"),
        ui_mode=ui if ui in ("form", "custom") else "none",
        api_mode=one("api") or "none",
        members_only=one("members only"),
    )
