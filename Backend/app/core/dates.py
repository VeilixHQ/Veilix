from datetime import datetime, timedelta

MONTHS_FR = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")
MONTHS_EN = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")


def _last_sunday(year: int, month: int) -> datetime:
    day = datetime(year, month + 1, 1) - timedelta(days=1)
    return day - timedelta(days=(day.weekday() + 1) % 7)


def paris(value: datetime) -> datetime:
    summer_start = _last_sunday(value.year, 3) + timedelta(hours=1)
    summer_end = _last_sunday(value.year, 10) + timedelta(hours=1)
    return value + timedelta(hours=2 if summer_start <= value < summer_end else 1)


def day_fr(value: datetime) -> str:
    local = paris(value)
    day = "1er" if local.day == 1 else str(local.day)
    return f"{day} {MONTHS_FR[local.month - 1]} {local.year}"


def date_fr(value: datetime) -> str:
    return f"{day_fr(value)} à {paris(value):%H:%M}"


def day_en(value: datetime) -> str:
    local = paris(value)
    return f"{local.day} {MONTHS_EN[local.month - 1]} {local.year}"


def date_en(value: datetime) -> str:
    return f"{day_en(value)} at {paris(value):%H:%M} (Paris time)"
