"""Venues that are really walking directions.

Some hosts keep the address for the ticket email and fill the venue with
"11 min walk from Tufnell Park underground or 13 min walk from Gospel Oak
overground (FULL DETAILS IN ORDER CONFIRMATION EMAIL…)". That becomes
"Near Tufnell Park": the station the host says is the shortest walk, or
failing that the one nearest the event's coordinates.
"""

from __future__ import annotations

import math
import re

from londo.stations import STATIONS

# the venue opens with a walk ("2 minutes from…"); a real name with
# directions after it ("The Loft, 5 mins from Brixton") is left alone
_WALK_RE = re.compile(r"^\W*(?:about |approx\.? |just )?\d+\s*-?\s*min(?:ute)?s?\b", re.I)
_TICKET_NOTE_RE = re.compile(r"confirmation e-?mail|scroll down", re.I)
_STATED_RE = re.compile(
    r"(\d+)\s*-?\s*min(?:ute)?s?\s+(?:walk(?:ing)?\s+)?(?:from|to)\s+(?:the\s+)?", re.I
)
_LONG = 60
_MAX_KM = 2.0  # further than this isn't "near"


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9&]+", " ", re.sub(r"['’]", "", text.lower()))).strip()


_BY_NORM = {_norm(name): name for name in STATIONS}


def is_directions(venue: str | None) -> bool:
    venue = venue or ""
    return bool(_WALK_RE.match(venue)) or (
        len(venue) > _LONG and bool(_TICKET_NOTE_RE.search(venue))
    )


def tidy_place(
    venue: str | None, address: str | None, lat: float | None = None, lng: float | None = None
) -> tuple[str | None, str | None]:
    """(venue, address) with directions swapped for "Near <station>".
    Anything else, or directions no station fits, comes back as it was."""
    if not is_directions(venue):
        return venue, address
    here = (lat, lng) if lat is not None and lng is not None else None
    station = _stated(venue, here) or (_nearest(here) if here else None)
    if not station:
        return venue, address
    if address and _TICKET_NOTE_RE.search(address):
        address = f"{station}, London"  # the directions, cut in two at a comma
    return f"Near {station}", address


def _stated(venue: str, here: tuple[float, float] | None) -> str | None:
    """The station the text itself puts fewest minutes away."""
    walks = []
    for m in _STATED_RE.finditer(venue):
        rest = _norm(venue[m.end() :]) + " "
        names = [n for n in _BY_NORM if rest.startswith(n + " ")]
        if not names:
            continue
        name = _BY_NORM[max(names, key=len)]
        if here is None or _km(here, STATIONS[name]) <= _MAX_KM:
            walks.append((int(m.group(1)), name))
    return min(walks)[1] if walks else None


def _nearest(here: tuple[float, float]) -> str | None:
    name = min(STATIONS, key=lambda n: _km(here, STATIONS[n]))
    return name if _km(here, STATIONS[name]) <= _MAX_KM else None


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    dy = (a[0] - b[0]) * 111.0
    dx = (a[1] - b[1]) * 111.0 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)
