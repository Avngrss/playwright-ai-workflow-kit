"""The one place test code may write to the console. Never pass secrets, tokens or personal data."""

from __future__ import annotations


class _SafeLogger:
    def info(self, message: str) -> None:
        print(message, flush=True)


safe_logger = _SafeLogger()
