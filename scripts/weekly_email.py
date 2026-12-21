"""psyconnect's weekly email: one version per interest ("edition"), built
from the same events and filters as the site, handed to Kit as broadcasts.

Each subscriber carries exactly one `edition:<topic>` tag in Kit — the
Worker (workers/subscribe) sets it from the page they signed up on, and
`tidy_editions` below repairs anyone with none or several. Each email
runs: PsyConnect's own next event; four top picks as cards, chosen by the
site's top-picks rules within the edition's topic; the rest of the week as
text, by day, leaning to the topic and its neighbours; then the site's
explore tiles. Everyone without an edition gets the general version, and
so does everyone in the smallest editions once there are more than Kit's
cap of MAX_BROADCASTS scheduled broadcasts allows. One tag per person is what stops anyone
getting two emails: Kit's broadcast filter takes a single all/any/none
group, so "general" is "none of the edition tags".

Modes:
    preview   write each edition's HTML to --out; never calls Kit
    draft     create Kit drafts to review and send by hand
    schedule  create Kit broadcasts scheduled for --send-at

Re-running is safe: broadcasts are named weekly:<date>:<edition> in their
description, and any draft or scheduled one with the same name is deleted
before it's created again.

Stdlib only, like build_site.py, so CI needs no installs:
    python3 scripts/weekly_email.py preview --out /tmp/weekly
    KIT_API_KEY=... python3 scripts/weekly_email.py draft
The key comes from the environment, or KIT_API_KEY= in the repo's .env.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_site as bs  # noqa: E402

KIT = "https://api.kit.com/v4"
SITE_ID = "psyconnect"

# Edition slug -> label. Priority order too: someone tagged with several
# topics but no edition (signed up before editions existed) gets the first.
# Kit won't take more scheduled broadcasts than this (18 Nov 2026)
MAX_BROADCASTS = 5

EDITIONS = {
    "psychedelics": "Psychedelics",
    "consciousness": "Consciousness",
    "spirituality": "Ceremony & ritual",
    "connection": "Connection & intimacy",
    "healing": "Healing & wellbeing",
}
# What sits next to each topic in the "also this week" section
RELATED = {
    "psychedelics": ("consciousness", "healing"),
    "consciousness": ("spirituality", "psychedelics"),
    "spirituality": ("consciousness", "healing"),
    "connection": ("healing", "spirituality"),
    "healing": ("connection", "spirituality"),
}
# Hosts whose gatherings belong in an edition even when an event isn't
# tagged with its topic: a walk or a mushroom workshop by a psychedelic
# society is tagged nature/connection, and in a week like 3 Dec 2026, when
# nothing was tagged psychedelics, that edition went out with no picks.
# They only fill picks the edition's own topic leaves empty.
EDITION_HOSTS = {
    "psychedelics": ("The Psychedelic Society", "London Psychedelic Community",
                     "The Maudsley Psychedelic Society"),
}
TEMPLATE = bs.ROOT / "kit" / "email-template.html"
TEMPLATE_NAME = "PsyConnect"
PICKS_MAX = 4  # the site's curated.maxTotal
ORG_MAX = 2  # per host among the picks: one busy venue shouldn't fill them
TOPIC_MAX = 2  # per main topic among the general edition's picks
LIST_MAX = 16  # the rest of the week, as text
LIST_ORG_MAX = 3
TILES_MAX = 6
SEND_WEEKDAY = 3  # Thursday: lands before the weekend's plans are made
SEND_HOUR = 9
WINDOW = timedelta(days=7)
# Send dates (London) with no email: a run for one of these exits before it
# touches Kit, so WEEKLY_EMAIL_MODE can stay on schedule. Preview still works.
# 24 Dec 2026: Christmas week had 6 events, none on psychedelics or
# consciousness; 31 Dec goes out as the New Year edition.
SKIP_SENDS = {"2026-12-24"}

# palette: psyconnect's light theme, as literal colours for email clients
CREAM, CARD, EDGE = "#f6efe4", "#fffcf5", "#e6d8c3"
INK, DIM, PLUM, OCHRE = "#3a2b20", "#6b5443", "#6d4160", "#8a5f14"
SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"


# ---------- data -----------------------------------------------------------

def setup_site() -> None:
    bs.SITE = bs.SITES[SITE_ID]
    bs.BASE_URL = bs.SITE["base_url"]
    bs.SITE_JSON = bs.read_site_block()


def topic_name(slug: str) -> str:
    return next(name for name, (s, _) in bs.TOPICS.items() if s == slug)


def topic_slugs(event: dict) -> set[str]:
    return {bs.TOPICS[t][0] for t in event.get("topics") or [] if t in bs.TOPICS}


def live_slugs() -> dict[str, str]:
    """Event pages the live site has right now: a listing scraped since the
    last deploy has none yet, and its link would 404."""
    url = f"{bs.BASE_URL}/event-pages.json"
    req = urllib.request.Request(url, headers={"User-Agent": "psyconnect-weekly"})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.load(res)


def next_send(now: datetime) -> datetime:
    local = now.astimezone(bs.LONDON)
    days = (SEND_WEEKDAY - local.weekday()) % 7
    at = (local + timedelta(days=days)).replace(
        hour=SEND_HOUR, minute=0, second=0, microsecond=0
    )
    return at if at > local else at + timedelta(days=7)


def site_events() -> list[dict]:
    return [e for e in bs.fetch_events() if bs.site_match(e)]


def week_events(events: list[dict], send_at: datetime) -> list[dict]:
    end = send_at + WINDOW
    return [e for e in events if send_at <= bs._parse_ts(e["start_at"]) < end]


def score(e: dict) -> float:
    s = float(e.get("quality_score") or 0)
    if bs._curated(e):
        s += 30
    if e.get("image_url"):
        s += 5
    return s


def is_featured(e: dict) -> bool:
    orgs = {o.lower() for o in (bs.SITE_JSON.get("featured") or {}).get("organizers") or []}
    return (e.get("organizer_name") or "").lower() in orgs


def series_key(e: dict) -> str:
    return re.sub(r"\W+", " ", (e.get("title") or "").lower()).strip()


def one_per_series(events: list[dict]) -> list[dict]:
    """A weekly class shouldn't fill a section: keep its best-placed date."""
    seen: set[str] = set()
    out = []
    for e in events:
        key = series_key(e)
        if key not in seen:
            seen.add(key)
            out.append(e)
    return out


def hosts(e: dict) -> set[str]:
    """Organiser and venue: a venue's many teachers count as the venue too."""
    return {x.lower() for x in (e.get("organizer_name"), e.get("venue_name")) if x}


def take(pool: list[dict], n: int, cap: int, counts: dict[str, int]) -> list[dict]:
    """Best first, but no host more than `cap` times (counts carries over)."""
    out = []
    for e in pool:
        if len(out) >= n:
            break
        if any(counts.get(h, 0) >= cap for h in hosts(e)):
            continue
        for h in hosts(e):
            counts[h] = counts.get(h, 0) + 1
        out.append(e)
    return out


def main_topic(e: dict) -> str | None:
    """An event's first edition topic (its topics list leads with the one
    it's mostly about), else its first topic of any kind."""
    slugs = [bs.TOPICS[t][0] for t in e.get("topics") or [] if t in bs.TOPICS]
    return next((t for t in slugs if t in EDITIONS), slugs[0] if slugs else None)


def spread(ordered: list[dict], n: int, cap: int, seed: list[dict] = ()) -> list[dict]:
    """`seed` plus up to n in all from `ordered`, keeping its order of
    preference: a topic not yet shown first, then a second of a topic,
    never more than `cap`, and ORG_MAX per host as elsewhere."""
    out: list[dict] = list(seed)
    for limit in range(1, cap + 1):
        for e in ordered:
            if len(out) >= n:
                return out
            t = main_topic(e)
            if (e not in out and all(sum(h in hosts(o) for o in out) < ORG_MAX for h in hosts(e))
                    and (t is None or sum(main_topic(o) == t for o in out) < limit)):
                out.append(e)
    return out


def top_picks(pool: list[dict], send_at: datetime, varied: bool = False) -> list[dict]:
    """The site's top-picks rules (bs._pick_curated: trusted hosts and
    series, Bohm dialogue pinned, one per host first), topped up by score
    when an edition's topic has fewer curated events than slots.

    `varied` (the general edition) also spreads the picks across topics:
    a different main topic for each where it can (curated events first,
    then by score), never more than TOPIC_MAX of one.

    _pick_curated counts its window from "now" and skips today's events,
    as the site's row should; the email's week is already cut, so it
    starts the evening before the send and Thursday's events count."""
    by_date = one_per_series(sorted(pool, key=lambda e: e["start_at"]))
    since = send_at - timedelta(hours=SEND_HOUR + 1)
    picks = bs._pick_curated(by_date, since, None, PICKS_MAX)
    if varied:
        # the site's own picks first (alwaysPick ahead: _pick_curated
        # returns them by date), then the curated events it passed over,
        # so one of those can stand in for a topic already shown
        terms = [t.lower() for t in bs.SITE_JSON["curated"].get("alwaysPick") or []]
        pinned = [e for e in picks if any(
            t in f"{e.get('title') or ''} {e.get('description') or ''}".lower() for t in terms)]
        more = bs._pick_curated(by_date, since, None, len(by_date))
        ordered = pinned + [e for e in picks if e not in pinned] + [e for e in more if e not in picks]
        # then the rest by score: a topic missing from the curated events
        # beats a second of one already shown
        ordered += [e for e in one_per_series(sorted(pool, key=score, reverse=True))
                    if series_key(e) not in {series_key(o) for o in ordered}]
        picks = spread(ordered, PICKS_MAX, TOPIC_MAX)
    counts: dict[str, int] = {}
    for e in picks:
        for h in hosts(e):
            counts[h] = counts.get(h, 0) + 1
    taken = {series_key(e) for e in picks}
    ranked = one_per_series(sorted(pool, key=score, reverse=True))
    # (the general edition only lands here if the topic cap left a gap)
    picks += take([e for e in ranked if series_key(e) not in taken],
                  PICKS_MAX - len(picks), ORG_MAX, counts)
    return sorted(picks, key=lambda e: e["start_at"])


def edition_sections(edition: str | None, events: list[dict], send_at: datetime) -> dict:
    """{featured, picks, rest, browse} for one edition (None = general)."""
    featured = sorted((e for e in events if is_featured(e)), key=lambda e: e["start_at"])[:1]
    pool = [e for e in events if e not in featured]
    mine = [e for e in pool if edition in topic_slugs(e)] if edition else pool
    picks = top_picks(mine, send_at, varied=edition is None)
    home = {h.lower() for h in EDITION_HOSTS.get(edition, ())}
    if home and len(picks) < PICKS_MAX:
        counts: dict[str, int] = {}
        for e in picks:
            for h in hosts(e):
                counts[h] = counts.get(h, 0) + 1
        taken = {series_key(e) for e in picks}
        extra = [e for e in one_per_series(sorted(pool, key=score, reverse=True))
                 if (e.get("organizer_name") or "").lower() in home
                 and series_key(e) not in taken]
        picks = sorted(picks + take(extra, PICKS_MAX - len(picks), ORG_MAX, counts),
                       key=lambda e: e["start_at"])

    shown = {series_key(e) for e in featured + picks}
    near = set(RELATED[edition]) if edition else set()

    def weight(e: dict) -> float:
        t = topic_slugs(e)
        return score(e) + (20 if edition in t else 0) + (10 if t & near else 0)

    ranked = one_per_series(sorted(pool, key=weight, reverse=True))
    rest = take([e for e in ranked if series_key(e) not in shown], LIST_MAX, LIST_ORG_MAX, {})
    return {
        "featured": featured,
        "picks": picks,
        "rest": sorted(rest, key=lambda e: e["start_at"]),
        "browse": browse_tiles(edition, events),
        "n": len(featured) + len(mine),  # the week's events for this edition
    }


# Practices with a page on the site: set by main() via bs.site_practices
PRACTICE_PAGES: list[tuple[str, dict, list[dict]]] = []


def browse_tiles(edition: str | None, week: list[dict]) -> list[dict]:
    """The site's explore tiles, counted for the week: the edition's own
    topic first, then the practices with most on (an edition's practices
    first), then this weekend's page."""
    keys = {(e["source"], e["source_id"]) for e in week}
    tiles = []
    if edition:
        n = sum(1 for e in week if edition in topic_slugs(e))
        if n:
            tiles.append({"name": EDITIONS[edition], "icon": edition,
                          "path": f"/t/{edition}/", "n": n, "track": f"topic-{edition}"})
    practices = []
    for slug_, spec, matched in PRACTICE_PAGES:
        on = [e for e in matched if (e["source"], e["source_id"]) in keys]
        if on:
            ours = sum(1 for e in on if edition in topic_slugs(e)) if edition else 0
            label = spec.get("chip") or spec["label"]
            practices.append(((ours, len(on)), {
                "name": label[:1].upper() + label[1:], "icon": slug_,
                "path": f"/p/{slug_}/", "n": len(on), "track": f"practice-{slug_}",
            }))
    practices.sort(key=lambda t: t[0], reverse=True)
    tiles += [t for _, t in practices][: TILES_MAX - 1 - len(tiles)]
    if bs._when_pages_on():
        n = sum(1 for e in week if bs._parse_ts(e["start_at"]).astimezone(bs.LONDON).weekday() >= 5)
        if n:
            tiles.append({"name": "This weekend", "icon": "weekend",
                          "path": "/this-weekend/", "n": n, "track": "when-weekend"})
    return tiles


# ---------- rendering ------------------------------------------------------

def tracked(url: str, campaign: str, content: str) -> str:
    """utm tags for the site's analytics; utm_content is the section the
    click came from, which also makes each section's link its own row in
    Kit's click report."""
    q = urllib.parse.urlencode({
        "utm_source": "kit", "utm_medium": "email",
        "utm_campaign": campaign, "utm_content": content,
    })
    return f"{url}?{q}"


def link(e: dict, slugs: dict[str, str], campaign: str, content: str) -> str:
    slug = slugs.get(f"{e['source']}:{e['source_id']}")
    if slug:
        return tracked(f"{bs.BASE_URL}/e/{slug}/", campaign, content)
    return e.get("source_url") or ""


def site_link(path: str, campaign: str, content: str) -> str:
    return tracked(f"{bs.BASE_URL}{path}", campaign, content)


def email_img(url: str, width: int) -> str:
    """The site's card crop: 2:1, centred, from the full-res original
    (bs.full_res, as the site's thumb() does). jpg, not the site's webp:
    Outlook and older mail apps can't show webp. Sized at 2x for retina."""
    src, crop = bs.full_res(url, width * 2)
    # keep an Eventbrite organiser's own crop box; drop its ratio, we set ours
    keep = crop if "precrop" in crop else ""
    return (
        "https://wsrv.nl/?url=" + urllib.parse.quote(src, safe="")
        + f"{keep}&w={width * 2}&h={width}&fit=cover&output=jpg&q=72"
    )


_served: dict[str, bool] = {}


def served_img(url: str, width: int) -> str | None:
    """email_img(), if wsrv can actually serve it, else None so the card
    goes imageless. Some hosts refuse wsrv (Dandelion's r2 403'd it in
    Dec 2026 and three of four picks went out as broken images); an email
    can't fall back in JS the way the site does. The scrape now mirrors
    those hosts' art, so this is the net for the next one."""
    src = email_img(url, width)
    if src not in _served:
        # a browser UA: wsrv refuses Python's default one
        req = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                ok = res.status == 200 and res.headers.get_content_type().startswith("image/")
        except (urllib.error.URLError, TimeoutError):
            ok = False
        if not ok:
            print(f"  image dropped, wsrv can't fetch it: {url}", file=sys.stderr)
        _served[src] = ok
    return src if _served[src] else None


ICON_PX = 44


def site_png(path: str, width: int) -> str:
    """A PNG on the site, served through wsrv.nl like the event art: on
    2026-10-30 the site's own images failed in a phone's mail app while
    wsrv's loaded (a stale DNS answer from Kit's A records, most likely),
    so every image in the email comes from the one host that worked."""
    return (
        "https://wsrv.nl/?url=" + urllib.parse.quote(f"{bs.BASE_URL}{path}", safe="")
        + f"&w={width}&output=png"
    )


def icon_path(name: str, tone: int) -> str:
    """An explore-tile glyph: a transparent PNG on the site
    (scripts/email_icons.py makes them), since mail apps won't show SVG.
    The -g names are new files, not the old tinted squares (-0, -1, -2)
    redrawn, so no mail proxy's cached copy of those turns up."""
    return f"/icons/email/{name}-g{tone}.png"


def icon_img(name: str, tone: int) -> str:
    return site_png(icon_path(name, tone), ICON_PX * 2)


def icon_tile(name: str, tone: int, px: int, radius: int) -> str:
    """The glyph over its tint. The tint is the cell's background, not part
    of the image, so a mail app's dark mode darkens it with everything
    else; Gmail leaves images alone, and a baked-in tint stayed a pale
    square on its dark background."""
    tint = bs.EMAIL_TONES[tone % 3][1]
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
        f'<td class="pc-tile" width="{px}" height="{px}" bgcolor="{tint}" '
        f'style="background-color:{tint};border-radius:{radius}px;">'
        f'<img src="{bs.esc(icon_img(name, tone % 3))}" width="{px}" height="{px}" alt="" '
        'style="display:block;border:0;"></td></tr></table>'
    )


def live(path: str) -> bool:
    """Whether the site serves this file yet. The email's own images go up
    with the site build: until a build has deployed them, the email does
    without (or makes do) rather than show a broken image."""
    req = urllib.request.Request(bs.BASE_URL + path,
                                 method="HEAD", headers={"User-Agent": "psyconnect-weekly"})
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return res.status == 200
    except (urllib.error.URLError, TimeoutError):
        return False


def event_icon(e: dict) -> str:
    """The icon the site would file this under: its most specific practice
    (5Rhythms before ecstatic dance), else its first topic, else a spark."""
    key = (e["source"], e["source_id"])
    practices = sorted(
        (slug_ for slug_, spec, matched in PRACTICE_PAGES
         if any((m["source"], m["source_id"]) == key for m in matched)),
        key=lambda p: not bs.PRACTICES[p].get("parent"),
    )
    if practices:
        return practices[0]
    topics = [t for t in EDITIONS if t in topic_slugs(e)]
    return topics[0] if topics else "spark"


def blurb(e: dict) -> str:
    text = (e.get("hook") or "").strip()
    if not text:
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", e.get("description") or "")).strip()
        if len(text) > 120:
            text = text[:117].rsplit(" ", 1)[0] + "…"
    return text


def meta_line(e: dict) -> str:
    parts = [bs.fmt_when_short(e)]
    venue = bs.clean_venue(e)
    if venue:
        parts.append(venue)
    price = bs.fmt_price(e)
    if price:
        parts.append(price)
    return " · ".join(parts)


def heading(title: str) -> str:
    return f"""
<tr><td style="padding:8px 0 12px;">
  <p class="pc-ochre" style="margin:0;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};letter-spacing:.08em;text-transform:uppercase;color:{OCHRE};">{bs.esc(title)}</p>
</td></tr>"""


COL = 272  # two cards and a 16px gap fill the template's 560px column


def event_card(e: dict, href: str) -> str:
    """One site-style card: 2:1 art over the text."""
    src = e.get("image_url") and served_img(e["image_url"], COL)
    if src:
        art = (
            f'<a href="{bs.esc(href)}"><img src="{bs.esc(src)}" '
            f'width="{COL}" height="{COL // 2}" alt="" style="display:block;border:0;width:100%;'
            f'height:auto;border-radius:14px 14px 0 0;"></a>'
        )
    else:
        # the site's imageless banner, in plain sand: a gradient is an
        # image to Gmail, which left it a bright block in dark mode, where a
        # plain colour darkens with the card
        art = (
            f'<div class="pc-banner" style="height:{COL // 2}px;border-radius:14px 14px 0 0;'
            'background-color:#eadbc4;"></div>'
        )
    hook = blurb(e)
    hook_html = (
        f'<p class="pc-dim" style="margin:4px 0 0;font-size:14px;line-height:1.45;font-family:{SANS};color:{DIM};">{bs.esc(hook)}</p>'
        if hook else ""
    )
    return f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pc-card" style="background:{CARD};border:1px solid {EDGE};border-radius:16px;">
<tr><td>{art}</td></tr>
<tr><td style="padding:12px 14px 14px;text-align:left;">
  <p class="pc-ochre" style="margin:0;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};color:{OCHRE};">{bs.esc(meta_line(e))}</p>
  <p style="margin:3px 0 0;font-weight:600;font-size:16px;line-height:1.3;font-family:{SANS};"><a href="{bs.esc(href)}" class="pc-ink" style="color:{INK};text-decoration:none;">{bs.esc(e.get("title") or "")}</a></p>
  {hook_html}
</td></tr></table>"""


def card_pair(cards: list[str]) -> str:
    """Two cards side by side that stack on a phone: inline-blocks wrap by
    themselves and the template's media query widens them to full width.
    No Outlook [if mso] tables — Outlook desktop simply stacks them.
    The row's font-size:0 (no whitespace gap between the blocks) is undone
    on each card: a client that drops the cards' own font styles would
    otherwise inherit the zero and show them blank."""
    col = (f'<div class="pc-col" style="display:inline-block;width:100%;max-width:{COL}px;'
           f'vertical-align:top;padding:0 0 16px;font-size:14px;line-height:1.45;">')
    gap = '<div class="pc-gap" style="display:inline-block;width:16px;"></div>'
    inner = gap.join(col + c + "</div>" for c in cards)
    return f'<tr><td style="font-size:0;line-height:0;text-align:left;">{inner}</td></tr>'


def grid(cards: list[str]) -> str:
    return "".join(card_pair(cards[i:i + 2]) for i in range(0, len(cards), 2))


def picks_section(title: str, events: list[dict], slugs: dict[str, str], campaign: str) -> str:
    cards = [event_card(e, href) for e in events if (href := link(e, slugs, campaign, "pick"))]
    return heading(title) + grid(cards) if cards else ""


LIST_ICON_PX = 32


def list_section(title: str, events: list[dict], slugs: dict[str, str], campaign: str,
                 icons: bool) -> str:
    """The rest of the week as text, by day: quick to scan, and a dozen
    lines weigh less than one image."""
    days: dict[str, list[str]] = {}
    for e in events:
        href = link(e, slugs, campaign, "list")
        if not href:
            continue
        start = bs._parse_ts(e["start_at"]).astimezone(bs.LONDON)
        meta = " · ".join(x for x in (f"{start:%H:%M}", bs.clean_venue(e), bs.fmt_price(e)) if x)
        text = (
            f'<p style="margin:0;font-weight:600;font-size:15px;line-height:1.35;font-family:{SANS};">'
            f'<a href="{bs.esc(href)}" class="pc-ink" style="color:{INK};text-decoration:none;">{bs.esc(e.get("title") or "")}</a><br>'
            f'<span class="pc-dim" style="font-size:13px;line-height:1.5;font-family:{SANS};color:{DIM};">{bs.esc(meta)}</span></p>'
        )
        rows = days.setdefault(f"{start:%A %-d %B}", [])
        icon = (
            f'<td width="{LIST_ICON_PX}" valign="top" style="padding:1px 12px 0 0;">'
            f'{icon_tile(event_icon(e), len(rows), LIST_ICON_PX, 8)}</td>'
            if icons else ""
        )
        rows.append(
            '<table role="presentation" cellpadding="0" cellspacing="0" border="0" '
            f'style="margin:0 0 10px;"><tr>{icon}<td valign="top">{text}</td></tr></table>'
        )
    if not days:
        return ""
    body = "".join(
        f'<tr><td class="pc-edge" style="padding:12px 0 2px;border-top:1px solid {EDGE};">'
        f'<p class="pc-plum" style="margin:0 0 8px;font-weight:600;font-size:13px;line-height:1.4;font-family:{SANS};color:{PLUM};">{bs.esc(day)}</p>'
        f'{"".join(rows)}</td></tr>'
        for day, rows in days.items()
    )
    return heading(title) + body + '<tr><td style="padding:0 0 14px;"></td></tr>'


def browse_section(tiles: list[dict], campaign: str, icons: bool) -> str:
    """The site's explore tiles: icon, name, how many this week."""
    cards = []
    for i, t in enumerate(tiles):
        href = site_link(t["path"], campaign, f"browse-{t['track']}")
        icon = (
            f'<td width="{ICON_PX}" style="padding:0 12px 0 0;"><a href="{bs.esc(href)}">'
            f'{icon_tile(t["icon"], i, ICON_PX, 10)}</a></td>'
            if icons else ""
        )
        cards.append(
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
            f'class="pc-card" style="background:{CARD};border:1px solid {EDGE};border-radius:14px;"><tr><td style="padding:8px;">'
            f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>{icon}'
            f'<td style="text-align:left;"><a href="{bs.esc(href)}" style="text-decoration:none;">'
            f'<span class="pc-ink" style="display:block;font-weight:600;font-size:15px;line-height:1.3;font-family:{SANS};color:{INK};">{bs.esc(t["name"])}</span>'
            f'<span class="pc-dim" style="display:block;margin:2px 0 0;font-size:12px;line-height:1.4;font-family:{SANS};color:{DIM};">{t["n"]} this week</span></a></td>'
            f'</tr></table></td></tr></table>'
        )
    if not cards:
        return ""
    # small enough to stay two across on a phone, so a plain table
    rows = "".join(
        "<tr>" + "".join(
            f'<td width="50%" valign="top" style="padding:0 {5 if j == 0 else 0}px 10px {5 if j else 0}px;">{c}</td>'
            for j, c in enumerate(cards[i:i + 2])
        ) + ("<td width=\"50%\"></td>" if len(cards[i:i + 2]) == 1 else "") + "</tr>"
        for i in range(0, len(cards), 2)
    )
    return (heading("Explore") + '<tr><td><table role="presentation" width="100%" '
            f'cellpadding="0" cellspacing="0" border="0">{rows}</table></td></tr>')


def featured_block(e: dict, href: str) -> str:
    img = ""
    src = e.get("image_url") and served_img(e["image_url"], 520)
    if src:
        img = (
            f'<a href="{bs.esc(href)}"><img src="{bs.esc(src)}" width="520" height="260" alt="" '
            f'style="display:block;border:0;width:100%;max-width:520px;height:auto;border-radius:12px;margin:0 0 12px;"></a>'
        )
    label = (bs.SITE_JSON.get("featured") or {}).get("label") or "Our next event"
    return f"""
<tr><td style="padding:0 0 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pc-card" style="background:{CARD};border:1px solid {EDGE};border-radius:16px;">
  <tr><td style="padding:16px;">
    <p class="pc-plum" style="margin:0 0 10px;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};letter-spacing:.08em;text-transform:uppercase;color:{PLUM};">{bs.esc(label)}</p>
    {img}
    <p class="pc-ochre" style="margin:0;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};color:{OCHRE};">{bs.esc(meta_line(e))}</p>
    <p style="margin:3px 0 0;font-weight:600;font-size:19px;line-height:1.3;font-family:{SANS};"><a href="{bs.esc(href)}" class="pc-ink" style="color:{INK};text-decoration:none;">{bs.esc(e.get("title") or "")}</a></p>
    <p class="pc-dim" style="margin:4px 0 0;font-size:14px;line-height:1.45;font-family:{SANS};color:{DIM};">{bs.esc(blurb(e))}</p>
  </td></tr></table>
</td></tr>"""


def community_block(campaign: str) -> str:
    """The WhatsApp community invite: a card linking to /join-community/
    (the invite itself sits behind that page's Turnstile check, never in
    the email). Only when the site builds that page."""
    join = bs.SITE_JSON.get("joinCommunity") or {}
    if not (join.get("workerUrl") and join.get("turnstileSiteKey")):
        return ""
    href = site_link("/join-community/", campaign, "community")
    return f"""
<tr><td style="padding:8px 0 18px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pc-card" style="background:{CARD};border:1px solid {EDGE};border-radius:16px;">
  <tr><td style="padding:16px;text-align:left;">
    <p class="pc-plum" style="margin:0 0 6px;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};letter-spacing:.08em;text-transform:uppercase;color:{PLUM};">Join the community</p>
    <p style="margin:0;font-weight:600;font-size:17px;line-height:1.3;font-family:{SANS};"><a href="{bs.esc(href)}" class="pc-ink" style="color:{INK};text-decoration:none;">Our WhatsApp community</a></p>
    <p class="pc-dim" style="margin:4px 0 12px;font-size:14px;line-height:1.45;font-family:{SANS};color:{DIM};">Meet people going to the same gatherings, share what's on and hear about PsyConnect events first.</p>
    <a href="{bs.esc(href)}" class="pc-plum" style="display:inline-block;color:{PLUM};font-weight:600;font-size:14px;line-height:1;font-family:{SANS};text-decoration:none;padding:10px 16px;border:1.5px solid {PLUM};border-radius:10px;">Join on WhatsApp →</a>
  </td></tr></table>
</td></tr>"""


def referral_block(campaign: str) -> str:
    """Pass it on: WhatsApp and email buttons with a ready-made message
    that links to the sign-up. The link says utm_source=friend, not
    email, so the friend's visit counts as a referral and the sign-up
    box shows for them (signup.js treats anyone arriving from the email
    as a reader already); #signup opens it straight away."""
    signup = f"{bs.BASE_URL}/?" + urllib.parse.urlencode({
        "utm_source": "friend", "utm_medium": "referral", "utm_campaign": "weekly-share",
    }) + "#signup"
    message = ("I get this weekly email of in-person gatherings in London — sound "
               "baths, ecstatic dance, circles, ceremonies. Thought you'd like it: " + signup)
    wa = "https://wa.me/?" + urllib.parse.urlencode({"text": message})
    mail = "mailto:?" + urllib.parse.urlencode(
        {"subject": "A weekly email you might like", "body": message},
        quote_via=urllib.parse.quote,
    )
    button = (f"display:inline-block;margin:0 8px 8px 0;color:{PLUM};font-weight:600;font-size:14px;"
              f"line-height:1;font-family:{SANS};text-decoration:none;padding:10px 16px;"
              f"border:1.5px solid {PLUM};border-radius:10px;")
    return f"""
<tr><td style="padding:8px 0 18px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pc-card" style="background:{CARD};border:1px solid {EDGE};border-radius:16px;">
  <tr><td style="padding:16px;text-align:left;">
    <p class="pc-plum" style="margin:0 0 6px;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};letter-spacing:.08em;text-transform:uppercase;color:{PLUM};">Pass it on</p>
    <p class="pc-ink" style="margin:0;font-weight:600;font-size:17px;line-height:1.3;font-family:{SANS};color:{INK};">Know someone who'd love this?</p>
    <p class="pc-dim" style="margin:4px 0 12px;font-size:14px;line-height:1.45;font-family:{SANS};color:{DIM};">We grow by word of mouth. Send a friend the link and they can get the weekly email too.</p>
    <a href="{bs.esc(wa)}" class="pc-plum" style="{button}">Share on WhatsApp</a><a href="{bs.esc(mail)}" class="pc-plum" style="{button}">Send by email</a>
  </td></tr></table>
</td></tr>"""


LOGO_PLATE, LOGO_DARK = "/logo-email-plate.png", "/logo-email-dark.png"


def logo_html(both: bool) -> str:
    """The wordmark. With both email logos deployed: the cream plate, which
    holds up when a mail app darkens the email by itself, and the bone one,
    hidden, that the template's dark-mode styles swap in. Without: the
    site's own."""
    if not both:
        return (f'<img src="{bs.esc(site_png("/logo.png", 360))}" width="180" alt="PsyConnect" '
                'style="display:block;margin:0 auto;border:0;width:180px;height:auto;">')
    # centred, so the plate's padding sits evenly either side
    return (
        f'<img class="pc-logo-light" src="{bs.esc(site_png(LOGO_PLATE, 394))}" width="197" alt="PsyConnect" '
        'style="display:block;margin:0 auto;border:0;width:197px;height:auto;">'
        f'<img class="pc-logo-dark" src="{bs.esc(site_png(LOGO_DARK, 360))}" width="180" alt="PsyConnect" '
        'style="display:none;mso-hide:all;margin:0 auto;border:0;width:180px;height:auto;">'
    )


def render(edition: str | None, secs: dict, send_at: datetime, slugs: dict[str, str],
           icons: bool, logo: bool = False) -> dict:
    """{subject, preview_text, content} for one edition."""
    campaign = f"weekly-{send_at:%Y-%m-%d}-{edition or 'general'}"
    end = send_at + WINDOW - timedelta(days=1)
    span = f"{send_at:%a %-d %b} – {end:%a %-d %b}"
    picks_title = f"Our {EDITIONS[edition].lower()} picks" if edition else "Our top picks this week"
    rest_title = "Also this week" if edition else "More this week"
    what = f"{EDITIONS[edition].lower()} gatherings" if edition else "gatherings"
    intro = (f"Hello! Here's our pick of in-person {what} across London this week. "
             "We hope something here speaks to you, and maybe we'll see you there.")

    featured = "".join(
        featured_block(e, href)
        for e in secs["featured"] if (href := link(e, slugs, campaign, "featured"))
    )
    body = (
        featured
        + picks_section(picks_title, secs["picks"], slugs, campaign)
        + list_section(rest_title, secs["rest"], slugs, campaign, icons)
        + browse_section(secs["browse"], campaign, icons)
        + community_block(campaign)
        + referral_block(campaign)
    )
    # Just the body: the background, footer, unsubscribe link and postal
    # address come from the PsyConnect template in Kit (kit/email-template.html).
    content = f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:4px 0 10px;text-align:center;"><a href="{bs.esc(site_link('/', campaign, 'logo'))}">{logo_html(logo)}</a></td></tr>
<tr><td align="center" style="padding:0 8px 26px;text-align:center;">
  <p class="pc-plum" style="margin:0 0 8px;font-weight:600;font-size:12px;line-height:1.4;font-family:{SANS};letter-spacing:.08em;text-transform:uppercase;color:{PLUM};">{bs.esc(span)}</p>
  <p class="pc-dim" style="margin:0 auto;max-width:440px;font-size:15px;line-height:1.55;font-family:{SANS};color:{DIM};">{bs.esc(intro)}</p>
</td></tr>
{body}
<tr><td style="padding:12px 0 28px;">
  <a href="{bs.esc(site_link('/', campaign, 'cta'))}" class="pc-cta" style="display:inline-block;background:{PLUM};color:#fdf6ee;font-weight:600;font-size:15px;line-height:1;font-family:{SANS};text-decoration:none;padding:13px 20px;border-radius:12px;">See everything on PsyConnect</a>
</td></tr>
</table>"""

    subject, preview = subject_lines(edition, secs, send_at, span,
                                     lambda e: bool(link(e, slugs, campaign, "")))
    return {"subject": subject, "preview_text": preview, "content": content}


# ---------- subject line ---------------------------------------------------

# The dates each series (by title) runs on, past and upcoming: set by
# main(). Dates, not listings: one event is often listed on several sites.
# A weekly class is always on, so it makes a dull headline.
SERIES_DATES: dict[str, set[str]] = {}
SUBJECT_MAX = 70  # about what a phone's inbox shows before cutting off


def headline_score(e: dict) -> float:
    """How well an event leads the subject: the pick score, plus a lot for
    our own featured event, plus a one-off over a weekly regular."""
    s = score(e)
    if is_featured(e):
        s += 100
    runs = len(SERIES_DATES.get(series_key(e)) or {""})
    if runs <= 1:
        s += 25
    elif runs >= 4:
        s -= 25
    return s


def short_title(e: dict) -> str:
    """The title as a subject can carry it: no "Monthly |" or "Special |" tag, no
    parentheses, no trailing "– London", and only the first part of a long
    "Name – subtitle" title."""
    t = re.sub(r"\s+", " ", e.get("title") or "").strip()
    t = re.sub(r"^(weekly|monthly|fortnightly)\s*[:–-]\s*|^\w+\s*\|\s*", "", t, flags=re.I)
    t = re.sub(r"\s*\([^)]*\)", "", t)
    t = re.sub(r"\s*(?:[-–|,]|\bin)\s*London\s*$", "", t, flags=re.I)
    if len(t) > 40:
        head = re.split(r"\s+[–|-]\s+|:\s+", t, maxsplit=1)[0]
        listed = t.split(", ", 1)[0]  # "Breathwork, Sound and Cacao": too vague cut
        if len(head) >= 8 and head != t:
            t = head
        elif len(listed) >= 15:
            t = listed
    return t.strip(" -–|:")


def subject_lines(edition: str | None, secs: dict, send_at: datetime, span: str,
                  linked) -> tuple[str, str]:
    """(subject, preview text). The subject leads with the email's best
    headline events (one-offs over weekly classes, different hosts), in one of a
    few shapes that change from week to week and edition to edition. The
    preview names whatever the subject left out."""
    # the cards first; the week's list can lead too (it's in the email),
    # a little behind, when it has a one-off the cards don't (on topic, in
    # an edition: the list also carries its neighbours)
    ranked = sorted(
        [(headline_score(e), e) for e in secs["featured"] + secs["picks"] if linked(e)]
        + [(headline_score(e) - 10, e) for e in secs["rest"]
           if linked(e) and (not edition or edition in topic_slugs(e))],
        key=lambda t: t[0], reverse=True,
    )
    leads: list[dict] = []
    for _, e in ranked:
        if all(not (hosts(e) & hosts(o)) for o in leads):
            leads.append(e)
        if len(leads) == 3:
            break
    names = [short_title(e) for e in leads]
    topic = EDITIONS[edition] if edition else None
    n = secs["n"]
    if not names:
        subject = f"{topic} this week in London" if topic else "This week in London"
        return subject, f"In-person gatherings across London, {span}."

    a = names[0]
    day = f"{bs._parse_ts(leads[0]['start_at']).astimezone(bs.LONDON):%A}"
    shapes = []
    if len(names) > 1:
        b = names[1]
        shapes += [f"{a}, {b} & more this week", f"This week: {a} and {b}"]
    shapes += [
        f"{topic} this week: {a}" if topic else f"This week in London: {a}",
        f"{a} + {n - 1} more gatherings this week" if n > 3 else f"This week: {a}",
        f"{day}: {a}, and more across London",
    ]
    # the week number turns the shapes over; the edition offsets them, so
    # the editions don't all read alike
    turn = send_at.isocalendar().week + (list(EDITIONS).index(edition) + 1 if edition else 0)
    order = shapes[turn % len(shapes):] + shapes[:turn % len(shapes)]
    subject = next((s for s in order if len(s) <= SUBJECT_MAX), None)
    if subject is None:  # a long title: the shortest shape, cut at a word
        shortest = min(order, key=len)
        subject = shortest[:SUBJECT_MAX - 1].rsplit(" ", 1)[0].rstrip(",:&+") + "…"

    left = [x for x in names if x not in subject]
    if n > 3:
        what = f"{n} {topic.lower()} gatherings" if topic else f"{n} gatherings"
    else:
        what = f"{topic} gatherings" if topic else "Gatherings"
    preview = f"{what} across London, {span}"
    preview += f" — including {' and '.join(left[:2])}." if left else "."
    return subject, preview


# ---------- Kit ------------------------------------------------------------

def api_key() -> str:
    key = os.environ.get("KIT_API_KEY", "")
    env = bs.ROOT / ".env"
    if not key and env.exists():
        m = re.search(r"^KIT_API_KEY=(.+)$", env.read_text(), re.M)
        key = m.group(1).strip().strip("'\"") if m else ""
    if not key:
        sys.exit("KIT_API_KEY missing (environment or .env)")
    return key


class Kit:
    def __init__(self, key: str):
        self.key = key

    def call(self, method: str, path: str, body: dict | None = None) -> dict:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(
            KIT + path, data=data, method=method,
            headers={
                "X-Kit-Api-Key": self.key,
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "psyconnect-weekly",
            },
        )
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as res:
                    raw = res.read()
                    return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as err:
                if err.code == 429 and attempt < 3:
                    time.sleep(20 * (attempt + 1))
                    continue
                detail = err.read().decode(errors="replace")[:500]
                raise SystemExit(f"Kit {method} {path}: {err.code} {detail}") from None
        raise SystemExit(f"Kit {method} {path}: rate limited")

    def paged(self, path: str, key: str) -> list[dict]:
        out, after = [], None
        while True:
            sep = "&" if "?" in path else "?"
            page = self.call("GET", f"{path}{sep}per_page=1000" + (f"&after={after}" if after else ""))
            out.extend(page.get(key) or [])
            pg = page.get("pagination") or {}
            if not pg.get("has_next_page"):
                return out
            after = pg.get("end_cursor")

    def tags(self) -> dict[str, int]:
        return {t["name"]: t["id"] for t in self.paged("/tags", "tags")}

    def tag_id(self, tags: dict[str, int], name: str) -> int:
        if name not in tags:
            tags[name] = self.call("POST", "/tags", {"name": name})["tag"]["id"]
        return tags[name]


def tidy_editions(kit: Kit, tags: dict[str, int]) -> dict[str, int]:
    """Exactly one edition tag per subscriber; returns edition -> member count."""
    ed_ids = {ed: kit.tag_id(tags, f"edition:{ed}") for ed in EDITIONS}
    members: dict[int, dict] = {}
    for name, tid in tags.items():
        ed = name.removeprefix("edition:")
        if name not in EDITIONS and not (name.startswith("edition:") and ed in EDITIONS):
            continue
        for s in kit.paged(f"/tags/{tid}/subscribers", "subscribers"):
            m = members.setdefault(s["id"], {"topics": set(), "editions": set()})
            (m["editions"] if name.startswith("edition:") else m["topics"]).add(ed)

    counts = dict.fromkeys(EDITIONS, 0)
    for sid, m in members.items():
        have = [ed for ed in EDITIONS if ed in m["editions"]]
        if not have:
            pick = next((ed for ed in EDITIONS if ed in m["topics"]), None)
            if pick:
                kit.call("POST", f"/tags/{ed_ids[pick]}/subscribers/{sid}", {})
                print(f"  subscriber {sid}: added edition:{pick}")
                counts[pick] += 1
            continue
        for extra in have[1:]:
            kit.call("DELETE", f"/tags/{ed_ids[extra]}/subscribers/{sid}")
            print(f"  subscriber {sid}: removed extra edition:{extra}")
        counts[have[0]] += 1
    return counts


def clear_previous(kit: Kit, prefix: str) -> None:
    for status in ("draft", "scheduled"):
        for b in kit.paged(f"/broadcasts?status={status}&slim=true", "broadcasts"):
            if (b.get("description") or "").startswith(prefix):
                kit.call("DELETE", f"/broadcasts/{b['id']}")
                print(f"  removed earlier {status} broadcast {b['id']} ({b['description']})")


def html_template(kit: Kit) -> int | None:
    """The PsyConnect template if it's in Kit, else the default HTML one
    ('Starting point' templates can't take API content)."""
    temps = kit.paged("/email_templates", "email_templates")
    html_ones = [t for t in temps if (t.get("category") or "").lower() == "html"]
    for t in html_ones:
        if (t.get("name") or "").strip().lower() == TEMPLATE_NAME.lower():
            return t["id"]
    print(f"  no '{TEMPLATE_NAME}' template in Kit: using the default (paste {TEMPLATE.relative_to(bs.ROOT)} into Kit)")
    for t in html_ones:
        if t.get("is_default"):
            return t["id"]
    return html_ones[0]["id"] if html_ones else None


# ---------- main -----------------------------------------------------------

def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("mode", choices=("preview", "draft", "schedule"))
    p.add_argument("--out", type=Path, default=bs.ROOT / "build-email")
    p.add_argument("--send-at", help="ISO time (London if no offset); default next Thursday 09:00")
    args = p.parse_args()

    setup_site()
    now = datetime.now(timezone.utc)
    if args.send_at:
        send_at = datetime.fromisoformat(args.send_at)
        if send_at.tzinfo is None:
            send_at = send_at.replace(tzinfo=bs.LONDON)
        send_at = send_at.astimezone(bs.LONDON)
    else:
        send_at = next_send(now)
    if args.mode != "preview" and f"{send_at:%Y-%m-%d}" in SKIP_SENDS:
        print(f"{send_at:%d %b %Y} is in SKIP_SENDS: no email this week")
        return
    upcoming = site_events()
    events = week_events(upcoming, send_at)
    slugs = live_slugs()
    # the practices with a page, as the site build decides it
    past = [e for e in bs.fetch_past_events() if bs.site_match(e)]
    PRACTICE_PAGES[:] = bs.site_practices(upcoming, past)
    SERIES_DATES.clear()
    for e in upcoming + past:
        SERIES_DATES.setdefault(series_key(e), set()).add(e["start_at"][:10])
    icons = live(icon_path("spark", 0))
    # the logo on its cream plate, with a bone one for dark mode
    # (scripts/email_logo.py), once the site serves them
    logo = live(LOGO_PLATE) and live(LOGO_DARK)
    print(f"Week from {send_at:%a %d %b %H:%M %Z}: {len(events)} events"
          + ("" if icons else " (icons not deployed yet: tiles without them)"))

    editions: list[str | None] = [*EDITIONS, None]
    built = {
        ed: render(ed, edition_sections(ed, events, send_at), send_at, slugs, icons, logo)
        for ed in editions
    }

    if args.mode == "preview":
        args.out.mkdir(parents=True, exist_ok=True)
        links = []
        for ed, mail in built.items():
            name = ed or "general"
            # as Kit will send it: wrapped in the template, footer filled in
            page = (
                TEMPLATE.read_text()
                .replace("{{ message_content }}", mail["content"])
                .replace("{{ unsubscribe_url }}", "#")
                .replace("{{ address }}", "[Kit’s postal address]")
            )
            page = re.sub(
                r"<body[^>]*>",
                lambda m: m.group(0)
                + f"<p style='font-size:13px;font-family:{SANS};padding:12px;margin:0;background:#222;color:#eee'>"
                f"<b>Subject:</b> {bs.esc(mail['subject'])}<br>"
                f"<b>Preview:</b> {bs.esc(mail['preview_text'])}</p>",
                page, count=1,
            )
            (args.out / f"{name}.html").write_text(page)
            links.append(f"<li><a href='{name}.html'>{name}</a> — {bs.esc(mail['subject'])}</li>")
        (args.out / "index.html").write_text(
            f"<!doctype html><meta charset='utf-8'><title>Weekly email preview</title>"
            f"<body style='font-size:15px;font-family:{SANS};padding:24px'><h1>Weekly email {send_at:%-d %b}</h1><ul>{''.join(links)}</ul>"
        )
        print(f"Wrote {len(built)} previews -> {args.out}/index.html")
        return

    kit = Kit(api_key())
    tags = kit.tags()
    print("Tidying edition tags…")
    counts = tidy_editions(kit, tags)
    print("  edition subscribers:", counts)
    template = html_template(kit)
    prefix = f"weekly:{send_at:%Y-%m-%d}:"
    clear_previous(kit, prefix)

    # Kit refuses a sixth scheduled broadcast ("too many broadcasts at
    # once", saved as a draft instead; staggering send times a minute
    # apart didn't help, 18 Nov 2026). So only the biggest editions get
    # their own email, and everyone else gets the general one.
    own = sorted((ed for ed in EDITIONS if counts.get(ed)), key=lambda ed: -counts[ed])
    own = own[: MAX_BROADCASTS - 1]
    ed_ids = [tags[f"edition:{ed}"] for ed in own]
    for ed, mail in built.items():
        if ed and not counts.get(ed):
            print(f"  {ed}: no subscribers, skipped")
            continue
        if ed and ed not in own:
            print(f"  {ed}: {counts[ed]} subscriber(s) get the general email (Kit's {MAX_BROADCASTS}-broadcast cap)")
            continue
        flt = (
            {"all": [{"type": "tag", "ids": [tags[f"edition:{ed}"]]}], "any": None, "none": None}
            if ed
            else {"all": None, "any": None, "none": [{"type": "tag", "ids": ed_ids}]}
        )
        body = {
            "content": mail["content"],
            "subject": mail["subject"],
            "preview_text": mail["preview_text"],
            "description": prefix + (ed or "general"),
            "public": False,
            "published_at": send_at.isoformat(),
            "send_at": send_at.isoformat() if args.mode == "schedule" else None,
            "subscriber_filter": [flt],
        }
        if template:
            body["email_template_id"] = template
        b = kit.call("POST", "/broadcasts", body)["broadcast"]
        print(f"  {ed or 'general'}: broadcast {b['id']} {b.get('status')} — {mail['subject']}")


if __name__ == "__main__":
    main()
