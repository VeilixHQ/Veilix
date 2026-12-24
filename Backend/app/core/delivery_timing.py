import threading
from collections import deque
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from app.core import supervision

WINDOW = 1000
MAX_UPSTREAM_SECONDS = 7 * 24 * 3600
UPSTREAM = "attente_avant_api_s"
PROCESSING = "traitement_api_ms"
SUBMISSION = "remise_a_stalwart_ms"
NAMES = (UPSTREAM, PROCESSING, SUBMISSION)

_lock = threading.Lock()
_samples: dict[str, deque] = {name: deque(maxlen=WINDOW) for name in NAMES}


def record(name: str, value: float) -> None:
    if supervision.report(supervision.MEASURE, name, float(value)):
        return
    with _lock:
        _samples[name].append(max(0.0, float(value)))


def upstream_seconds(headers: list[tuple[str, str]], now: datetime | None = None) -> float | None:
    received = next((value for name, value in headers if name.lower() == "received"), None)
    if not received or ";" not in received:
        return None
    try:
        stamped = parsedate_to_datetime(received.rpartition(";")[2].strip())
    except (TypeError, ValueError, IndexError):
        return None
    if stamped.tzinfo is None:
        stamped = stamped.replace(tzinfo=timezone.utc)
    waited = ((now or datetime.now(timezone.utc)) - stamped).total_seconds()
    if not 0 <= waited <= MAX_UPSTREAM_SECONDS:
        return None
    return waited


def _rank(ordered: list[float], share: float) -> float:
    return ordered[min(len(ordered) - 1, int(share * len(ordered)))]


def summary() -> dict:
    with _lock:
        snapshot = {name: sorted(values) for name, values in _samples.items()}
    report = {"fenetre": WINDOW}
    for name, ordered in snapshot.items():
        if not ordered:
            report[name] = {"mesures": 0}
            continue
        report[name] = {
            "mesures": len(ordered),
            "mediane": round(_rank(ordered, 0.5), 1),
            "p90": round(_rank(ordered, 0.9), 1),
            "p99": round(_rank(ordered, 0.99), 1),
            "max": round(ordered[-1], 1),
        }
    return report


def reset() -> None:
    with _lock:
        for values in _samples.values():
            values.clear()
