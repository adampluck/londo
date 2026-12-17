from __future__ import annotations

import hashlib
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

from londo.models import Event
from londo.near import tidy_place

logger = logging.getLogger(__name__)

CHUNK_SIZE = 100


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def load_dotenv(path: str | Path = ".env") -> None:
    """Minimal .env loader — existing environment variables win.

    Looks in the current directory first, then the project root, so the
    CLI works from anywhere once it's on the PATH.
    """
    env_path = Path(path)
    if not env_path.exists():
        env_path = PROJECT_ROOT / path
    if not env_path.exists():
        return
    for line in env_path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip("'\""))


class SupabaseStore:
    """Writes events to a Supabase `events` table via the PostgREST API."""

    def __init__(self, url: str | None = None, service_key: str | None = None):
        self.url = (url or os.environ.get("SUPABASE_URL", "")).rstrip("/")
        self.key = service_key or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
        if not self.url or not self.key:
            raise ValueError(
                "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set "
                "(in the environment or a .env file)"
            )
        self.session = requests.Session()
        self.session.headers.update(
            {
                "apikey": self.key,
                "Authorization": f"Bearer {self.key}",
                "Content-Type": "application/json",
            }
        )

    # Columns added by migrations/2026-06-12_enrichment_and_submissions.sql.
    # If that migration hasn't been applied yet, upserts retry without them.
    ENRICHMENT_COLUMNS = (
        "category", "topics", "traits", "hook", "quality_score", "area",
        "enriched_at",
    )

    def upsert_events(self, events: list[Event]) -> int:
        # Postgres rejects a batch that touches the same row twice
        # ("ON CONFLICT DO UPDATE cannot affect row a second time"), and the
        # same event can be reached via different URLs. First copy wins —
        # the dedupe pass puts the canonical (unmarked) copy first.
        unique: dict[tuple[str, str], dict] = {}
        for event in events:
            unique.setdefault((event.source, event.source_id), _event_to_row(event))
        rows = list(unique.values())
        self._mirror_images(rows)
        if len(rows) < len(events):
            logger.info(
                "Collapsed %d same-row events in batch", len(events) - len(rows)
            )
        endpoint = f"{self.url}/rest/v1/events?on_conflict=source,source_id"

        strip_enrichment = False
        written = 0
        for i in range(0, len(rows), CHUNK_SIZE):
            chunk = rows[i : i + CHUNK_SIZE]
            if strip_enrichment:
                chunk = [_without_enrichment(r) for r in chunk]
            response = self.session.post(
                endpoint,
                json=chunk,
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
                timeout=60,
            )
            if response.status_code == 400 and not strip_enrichment and any(
                c in response.text for c in self.ENRICHMENT_COLUMNS
            ):
                logger.warning(
                    "Events table is missing enrichment columns - apply "
                    "migrations/2026-06-12_enrichment_and_submissions.sql. "
                    "Retrying without enrichment fields."
                )
                strip_enrichment = True
                response = self.session.post(
                    endpoint,
                    json=[_without_enrichment(r) for r in chunk],
                    headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
                    timeout=60,
                )
            if response.status_code >= 400:
                logger.error(
                    "Upsert failed (%d): %s", response.status_code, response.text
                )
                response.raise_for_status()
            written += len(chunk)

        logger.info("Upserted %d events to Supabase", written)
        return written

    # PostgREST caps a response at 1000 rows, so this has to be paged: an
    # enriched event missing from the map is re-classified on every run, and
    # the bill for that grows with the table.
    PAGE = 1000

    def fetch_enrichment(self) -> dict[tuple[str, str], dict]:
        """Existing enrichment keyed by (source, source_id), so the scrape
        only pays for LLM calls on events it hasn't classified before."""
        cols = "source,source_id," + ",".join(self.ENRICHMENT_COLUMNS)
        url = f"{self.url}/rest/v1/events?select={cols}&enriched_at=not.is.null"
        out: dict[tuple[str, str], dict] = {}
        offset = 0
        while True:
            response = self.session.get(
                f"{url}&order=source.asc,source_id.asc"
                f"&offset={offset}&limit={self.PAGE}",
                timeout=60,
            )
            if response.status_code == 400:  # migration not applied yet
                return {}
            response.raise_for_status()
            rows = response.json()
            out.update({(r["source"], r["source_id"]): r for r in rows})
            if len(rows) < self.PAGE:
                break
            offset += self.PAGE
        logger.info("Loaded enrichment for %d events", len(out))
        return out

    def fetch_places(self) -> list[dict]:
        """Every stored venue + address that has coordinates, so the
        geocoder looks each place up once rather than on every run."""
        url = (
            f"{self.url}/rest/v1/events?select=venue_name,address,latitude,longitude"
            "&latitude=not.is.null&longitude=not.is.null"
        )
        out: list[dict] = []
        offset = 0
        while True:
            response = self.session.get(
                f"{url}&order=source.asc,source_id.asc"
                f"&offset={offset}&limit={self.PAGE}",
                timeout=60,
            )
            response.raise_for_status()
            rows = response.json()
            out.extend(rows)
            if len(rows) < self.PAGE:
                break
            offset += self.PAGE
        logger.info("Loaded %d placed rows", len(out))
        return out

    def fetch_pending_submissions(self) -> list[dict]:
        response = self.session.get(
            f"{self.url}/rest/v1/submissions?status=eq.pending&select=*"
            "&order=created_at.asc&limit=100",
            timeout=30,
        )
        if response.status_code in (400, 404):  # table not created yet
            return []
        response.raise_for_status()
        return response.json()

    def purge_old_submissions(self, days: int = 30) -> None:
        """Delete resolved submissions after a while: keeps the table small
        under flooding, and frees their URLs for honest resubmission."""

        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        response = self.session.delete(
            f"{self.url}/rest/v1/submissions"
            f"?status=neq.pending&reviewed_at=lt.{cutoff}",
            headers={"Prefer": "return=minimal"},
            timeout=30,
        )
        if response.status_code not in (400, 404):  # table may not exist yet
            response.raise_for_status()

    def resolve_submission(self, submission_id: str, status: str, reason: str) -> None:
        response = self.session.patch(
            f"{self.url}/rest/v1/submissions?id=eq.{submission_id}",
            json={
                "status": status,
                "reason": reason,
                "reviewed_at": datetime.now(timezone.utc).isoformat(),
            },
            headers={"Prefer": "return=minimal"},
            timeout=30,
        )
        response.raise_for_status()

    def upsert_seeds(self, seeds: list[dict]) -> None:
        if not seeds:
            return
        response = self.session.post(
            f"{self.url}/rest/v1/seeds?on_conflict=url",
            json=seeds,
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            timeout=30,
        )
        response.raise_for_status()
        logger.info("Upserted %d seeds", len(seeds))

    # Flyer photos from chat exports. A public bucket, created on first
    # use; objects are named by content hash so a reposted flyer reuses
    # the same file.
    IMAGE_BUCKET = "event-images"

    def upload_image(self, data: bytes, name: str, content_type: str = "image/jpeg") -> str:
        """Store an image in Supabase Storage and return its public URL."""
        self._ensure_bucket()
        response = self.session.post(
            f"{self.url}/storage/v1/object/{self.IMAGE_BUCKET}/{name}",
            data=data,
            headers={"Content-Type": content_type, "x-upsert": "true"},
            timeout=60,
        )
        if response.status_code >= 400:
            logger.error("Image upload failed (%d): %s", response.status_code, response.text)
            response.raise_for_status()
        return f"{self.url}/storage/v1/object/public/{self.IMAGE_BUCKET}/{name}"

    # Image hosts that refuse wsrv.nl, the resizing proxy the site and the
    # weekly email put every event image through. Dandelion's r2 host 403s
    # it (Dec 2026) though it serves browsers fine; the site falls back to
    # the original in JS, but an email can't, so its cards went blank.
    # Their art is copied into our bucket, which wsrv fetches happily.
    MIRROR_HOSTS = ("r2.dandelion.events",)
    MIRROR_PREFIX = "mirror"
    _mirrored: set[str] | None = None

    def _mirror_images(self, rows: list[dict]) -> None:
        """Point rows' image_url at our copy when the host refuses wsrv.
        Copies are named by a hash of the source URL (Dandelion's carry
        UUIDs, so a new upload is a new URL) and made once. Any failure
        keeps the original URL: the site's JS fallback still shows it."""
        for row in rows:
            url = row.get("image_url") or ""
            host = re.match(r"https?://([^/]+)/", url)
            if not host or host.group(1).lower() not in self.MIRROR_HOSTS:
                continue
            try:
                row["image_url"] = self._mirror(url)
            except Exception as exc:  # noqa: BLE001 - never fail the upsert over art
                logger.warning("Couldn't mirror %s: %s", url, exc)

    def _mirror(self, url: str) -> str:
        ext = re.search(r"\.(jpe?g|png|webp|gif)$", url.split("?")[0], re.I)
        name = hashlib.sha256(url.encode()).hexdigest()[:40] + (
            "." + ext.group(1).lower() if ext else ".jpg"
        )
        public = f"{self.url}/storage/v1/object/public/{self.IMAGE_BUCKET}/{self.MIRROR_PREFIX}/{name}"
        if name in self._existing_mirrors():
            return public
        # plain requests, not self.session: no Supabase key to a third party
        res = requests.get(url, timeout=60, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"})
        res.raise_for_status()
        ctype = res.headers.get("Content-Type", "").split(";")[0].strip()
        if not ctype.startswith("image/"):
            raise ValueError(f"not an image ({ctype or 'no type'})")
        self.upload_image(res.content, f"{self.MIRROR_PREFIX}/{name}", ctype)
        self._mirrored.add(name)
        return public

    def _existing_mirrors(self) -> set[str]:
        """Names already in the mirror folder, listed once per run."""
        if self._mirrored is None:
            self._ensure_bucket()
            names: set[str] = set()
            offset = 0
            while True:
                response = self.session.post(
                    f"{self.url}/storage/v1/object/list/{self.IMAGE_BUCKET}",
                    json={"prefix": self.MIRROR_PREFIX, "limit": 1000, "offset": offset},
                    timeout=30,
                )
                response.raise_for_status()
                batch = response.json()
                names.update(o["name"] for o in batch if o.get("id"))
                if len(batch) < 1000:
                    break
                offset += 1000
            self._mirrored = names
        return self._mirrored

    _bucket_ready = False

    def _ensure_bucket(self) -> None:
        if self._bucket_ready:
            return
        response = self.session.post(
            f"{self.url}/storage/v1/bucket",
            json={"id": self.IMAGE_BUCKET, "name": self.IMAGE_BUCKET, "public": True},
            timeout=30,
        )
        # 400/409 = already exists (the error code differs by storage version)
        if response.status_code >= 400 and "already exists" not in response.text.lower():
            logger.error("Bucket create failed (%d): %s", response.status_code, response.text)
            response.raise_for_status()
        self._bucket_ready = True

    def fetch_upcoming_events(self, source: str | None = None) -> list[Event]:
        """Upcoming rows (of one source, or all), rebuilt as Events.

        Chat-ingested listings have no page to re-fetch, so the daily
        scrape re-emits them from here: that re-stamps last_seen_at (the
        frontend drops anything unseen for 3 days) and lets dedupe mark
        them as copies when a platform listing of the same event turns up.
        The chat ingest reads every source so a new flyer can be matched
        against what's already listed."""
        # "Z" rather than isoformat(): "+00:00" reads as a space in a query string
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        source_filter = f"&source=eq.{source}" if source else ""
        response = self.session.get(
            f"{self.url}/rest/v1/events?select=*{source_filter}"
            f"&start_at=gte.{now}&duplicate_of=is.null"
            f"&order=start_at.asc&limit={self.PAGE}",
            timeout=30,
        )
        response.raise_for_status()
        return [_row_to_event(r) for r in response.json()]

    def upcoming_counts(self, seen_days: int = 3) -> dict[str, int]:
        """Upcoming rows per source that a scrape has seen lately (the
        frontend's three days by default): what each source normally
        brings, for the scrape's health check."""
        now = datetime.now(timezone.utc)
        fmt = "%Y-%m-%dT%H:%M:%SZ"
        url = (
            f"{self.url}/rest/v1/events?select=source"
            f"&start_at=gte.{now.strftime(fmt)}"
            f"&last_seen_at=gte.{(now - timedelta(days=seen_days)).strftime(fmt)}"
        )
        counts: dict[str, int] = {}
        offset = 0
        while True:
            response = self.session.get(
                f"{url}&order=source.asc,source_id.asc&offset={offset}&limit={self.PAGE}",
                timeout=60,
            )
            response.raise_for_status()
            rows = response.json()
            for r in rows:
                counts[r["source"]] = counts.get(r["source"], 0) + 1
            if len(rows) < self.PAGE:
                return counts
            offset += self.PAGE

    def fetch_active_seeds(self) -> list[dict]:
        response = self.session.get(
            f"{self.url}/rest/v1/seeds?active=is.true&select=*", timeout=30
        )
        response.raise_for_status()
        return response.json()


def _event_to_row(event: Event) -> dict:
    loc = event.location
    prices = [float(t.amount) for t in event.price_tiers]

    start_at = event.start_datetime
    if start_at is None and event.start_date is not None:
        start_at = datetime(
            event.start_date.year,
            event.start_date.month,
            event.start_date.day,
            tzinfo=timezone.utc,
        )

    venue, address = (
        tidy_place(loc.venue_name, loc.address, loc.latitude, loc.longitude)
        if loc
        else (None, None)
    )

    return {
        "source": event.source,
        "source_id": event.source_id,
        "source_url": event.source_url,
        "external_ref": event.external_ref,
        "dedupe_key": event.dedupe_key,
        "duplicate_of": event.duplicate_of,
        "title": event.title,
        "description": event.description,
        "start_at": start_at.isoformat() if start_at else None,
        "end_at": event.end_datetime.isoformat() if event.end_datetime else None,
        "is_all_day": event.is_all_day,
        "venue_name": venue,
        "address": address,
        "city": (loc.city if loc else None) or "London",
        "latitude": loc.latitude if loc else None,
        "longitude": loc.longitude if loc else None,
        "is_online": event.is_online,
        "image_url": event.image_url,
        "tags": event.tags,
        "price_min": min(prices) if prices else None,
        "price_max": max(prices) if prices else None,
        "is_free": event.is_free or (bool(prices) and max(prices) == 0),
        "organizer_name": event.organizer.name if event.organizer else None,
        "organizer_url": event.organizer.url if event.organizer else None,
        "category": event.category,
        "topics": event.topics,
        "traits": event.traits,
        "hook": event.hook,
        "quality_score": event.quality_score,
        "area": event.area,
        "enriched_at": event.enriched_at.isoformat() if event.enriched_at else None,
        "last_seen_at": event.scraped_at.isoformat(),
    }


def _row_to_event(row: dict) -> Event:
    """Inverse of _event_to_row for the columns the scraper owns (hidden and
    first_seen_at stay with the database)."""
    from decimal import Decimal

    from londo.models import Location, Organizer, PriceTier

    location = None
    if row.get("address") or row.get("venue_name"):
        location = Location(
            venue_name=row.get("venue_name"),
            address=row.get("address") or row.get("venue_name"),
            city=row.get("city"),
            latitude=row.get("latitude"),
            longitude=row.get("longitude"),
        )
    price_tiers = []
    for amount in {row.get("price_min"), row.get("price_max")} - {None}:
        price_tiers.append(PriceTier(name="Ticket", amount=Decimal(str(amount))))
    price_tiers.sort(key=lambda t: t.amount)

    def _dt(value):
        if not value:
            return None
        # Postgres trims trailing zeros from fractional seconds
        # ("…01.34749+00:00"); pad to the 6 digits fromisoformat expects
        value = re.sub(r"\.(\d{1,6})", lambda m: "." + m.group(1).ljust(6, "0"), value)
        return datetime.fromisoformat(value.replace("Z", "+00:00"))

    return Event(
        source=row["source"],
        source_id=row["source_id"],
        source_url=row.get("source_url") or "",
        external_ref=row.get("external_ref"),
        title=row["title"],
        description=row.get("description"),
        start_datetime=_dt(row.get("start_at")),
        end_datetime=_dt(row.get("end_at")),
        is_all_day=bool(row.get("is_all_day")),
        location=location,
        is_online=bool(row.get("is_online")),
        image_url=row.get("image_url"),
        tags=row.get("tags") or [],
        price_tiers=price_tiers,
        is_free=bool(row.get("is_free")),
        organizer=Organizer(name=row["organizer_name"], url=row.get("organizer_url"))
        if row.get("organizer_name")
        else None,
        category=row.get("category"),
        topics=row.get("topics") or [],
        traits=row.get("traits") or [],
        hook=row.get("hook"),
        quality_score=row.get("quality_score"),
        area=row.get("area"),
        enriched_at=_dt(row.get("enriched_at")),
        scraped_at=datetime.now(timezone.utc),
    )


def _without_enrichment(row: dict) -> dict:
    return {
        k: v for k, v in row.items()
        if k not in SupabaseStore.ENRICHMENT_COLUMNS
    }
