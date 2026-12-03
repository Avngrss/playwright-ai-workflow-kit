"""Dates and numbers as an app's pages show them: in the time zone and language its browser runs in (the map's
```app-wide `timezone:` / `locale:`; UTC and en-US without them — the browser gets the same, src/fixtures/base.py). An
app's display helpers (src/assertions/<app>/display.py) build each block's expected text with these, matched to what
the page shows live — never `strftime` or the machine's locale, which follow the machine running the tests.

The options are the browser's own (`Intl.DateTimeFormat` / `Intl.NumberFormat`), written as keywords; Babel formats
them with the same CLDR data the browser has:

    def shown_date(value): return date_as_shown("shop", value, day="numeric", month="short", year="numeric")
    number_as_shown("shop", 1234.5, style="currency", currency="EUR")
"""

from __future__ import annotations

import copy
import re
from datetime import date, datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

from src.setup.app_wide import zone_and_locale_of

_DATE_PARTS = {
    "era": {"short": "G", "long": "GGGG", "narrow": "GGGGG"},
    "year": {"numeric": "y", "2-digit": "yy"},
    "month": {"numeric": "M", "2-digit": "MM", "short": "MMM", "long": "MMMM", "narrow": "MMMMM"},
    "day": {"numeric": "d", "2-digit": "dd"},
    "weekday": {"short": "EEE", "long": "EEEE", "narrow": "EEEEE"},
    "minute": {"numeric": "mm", "2-digit": "mm"},
    "second": {"numeric": "ss", "2-digit": "ss"},
    "timeZoneName": {"short": "z", "long": "zzzz"},
}


def _moment(value: datetime | date | float | str) -> datetime:
    """A datetime (naive = UTC), a date, epoch milliseconds (as the browser's `Date`) or an ISO text."""
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc)
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value / 1000, tz=timezone.utc)
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _locale(tag: str) -> Any:
    from babel import Locale

    return Locale.parse(tag.replace("-", "_"))


def _skeleton(locale: Any, options: dict[str, Any]) -> str:
    parts = [_DATE_PARTS[name][value] for name, value in options.items() if name in _DATE_PARTS]
    if "hour" in options:
        twelve = options.get("hour12")
        if twelve is None:
            twelve = "h" in str(locale.time_formats["short"].pattern).replace("'h'", "")
        letter = "h" if twelve else "H"
        parts.append(letter * (2 if options["hour"] == "2-digit" else 1))
    return "".join(parts)


_FAMILIES = {"E": "E", "c": "E", "e": "E", "M": "M", "L": "M", "d": "d", "y": "y", "G": "G", "h": "h", "H": "h", "k": "h", "K": "h", "z": "z", "v": "z"}


def _widened(pattern: str, skeleton: str) -> str:
    """The locale's pattern for the closest skeleton, its fields as wide as asked — as the browser's ICU adjusts them
    ("E d MMMM" asked as a long weekday → "EEEE d MMMM"); a numeric month never turns into a name, nor the reverse."""
    asked = {_FAMILIES[letter]: len(run) for run, letter in ((match.group(0), match.group(1)) for match in re.finditer(r"([A-Za-z])\1*", skeleton)) if letter in _FAMILIES}

    def widen(match: re.Match[str]) -> str:
        run = match.group(0)
        family = _FAMILIES.get(run[0])
        want = asked.get(family or "")
        if not want or want == len(run) or (family == "M" and (want >= 3) != (len(run) >= 3)) or (family == "h" and want < len(run)):
            return run
        return run[0] * want

    parts = re.split(r"('(?:[^']|'')*')", pattern)
    return "".join(part if part.startswith("'") else re.sub(r"([A-Za-z])\1*", widen, part) for part in parts)


def date_as_shown(platform: str, value: datetime | date | float | str, pattern: str | None = None, **options: Any) -> str:
    """A date or time as the app's pages show it — `day="numeric", month="short", year="numeric"` (the browser's
    options), or a CLDR `pattern` when the app shows a fixed one ("dd.MM.yyyy")."""
    from babel.dates import format_datetime, match_skeleton

    zone, tag = zone_and_locale_of(platform)
    locale = _locale(tag)
    moment = _moment(value)
    if not pattern:
        skeleton = _skeleton(locale, options or {"year": "numeric", "month": "numeric", "day": "numeric"})
        closest = match_skeleton(skeleton, locale.datetime_skeletons)
        pattern = _widened(str(locale.datetime_skeletons[closest].pattern), skeleton) if closest else skeleton
    return format_datetime(moment, pattern, tzinfo=ZoneInfo(zone), locale=locale)


def number_as_shown(
    platform: str,
    value: float,
    style: str = "decimal",
    currency: str | None = None,
    minimum_fraction_digits: int | None = None,
    maximum_fraction_digits: int | None = None,
    use_grouping: bool = True,
) -> str:
    """A number, an amount or a percentage as the app's pages show it: `number_as_shown("shop", 1234.5,
    style="currency", currency="EUR")` — the browser's options, written as keywords."""
    from babel.numbers import get_currency_precision

    locale = _locale(zone_and_locale_of(platform)[1])
    if style == "currency":
        if not currency:
            raise ValueError('number_as_shown: style="currency" needs currency="<ISO code>"')
        pattern = copy.copy(locale.currency_formats["standard"])
        digits = get_currency_precision(currency)
        default = (digits, digits)
    elif style == "percent":
        pattern = copy.copy(locale.percent_formats[None])
        default = (0, 0)
    else:
        pattern = copy.copy(locale.decimal_formats[None])
        default = (0, 3)
    low = default[0] if minimum_fraction_digits is None else minimum_fraction_digits
    high = max(low, default[1] if maximum_fraction_digits is None else maximum_fraction_digits)
    pattern.frac_prec = (low, high)
    if not use_grouping:
        pattern.grouping = (1000, 1000)
    return pattern.apply(value, locale, currency=currency, currency_digits=False)
