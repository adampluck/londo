(function () {
  "use strict";

  const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.LONDO_CONFIG;
  // Per-site block (sites/<name>/config.js): dataset filter, topic nav,
  // feature flags. Absent on londo — every fallback below is londo's
  // current behavior.
  const SITE = window.LONDO_CONFIG.SITE || {};
  const FEATURES = SITE.features || {};

  // Sites with `animateDayChange: false` repaint the grid without the card
  // settle animation when a date tick is clicked — the strip stays put, so
  // re-animating every card under it reads as flicker rather than arrival.
  let skipCardAnim = false;
  function renderWithoutCardAnim() {
    skipCardAnim = FEATURES.animateDayChange === false;
    try {
      render();
    } finally {
      skipCardAnim = false;
    }
  }

  // Tapping a date on a small screen changes the list below the fold
  // (featured/top picks sit between the ticker and #events), so nothing
  // visible appears to happen. Scroll the results into view to confirm
  // the tap registered.
  function scrollToEvents() {
    const el = document.getElementById("events");
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // --- PWA install / launch helpers -------------------------------------
  const UA = navigator.userAgent || "";
  function isStandalone() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true // iOS Safari home-screen apps
    );
  }
  function isIOS() {
    return (
      /iphone|ipad|ipod/i.test(UA) ||
      // iPadOS 13+ masquerades as desktop Safari; touch points give it away
      (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1)
    );
  }
  // iOS install must go through Safari's Share sheet; other iOS browsers and
  // in-app webviews (FB/IG/etc.) can't add to the home screen, so don't nudge.
  function isIOSSafari() {
    return (
      isIOS() &&
      !/CriOS|FxiOS|EdgiOS|GSA|FBAN|FBAV|Instagram|Line\//.test(UA)
    );
  }
  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  // londo and psyconnect share the github.io origin, so localStorage keys
  // must be site-prefixed (same reasoning as the SW cache name in sw.js).
  function storeKey(suffix) {
    return `${SITE.id || "londo"}:${suffix}`;
  }

  // Event art comes straight from the organiser's ticketing CDN at whatever
  // size they uploaded — routinely 300KB-1.7MB PNGs painted into a 265px
  // card, so a week's browse pulled ~15MB. wsrv.nl re-encodes to webp at the
  // size we actually render. Callers keep the original as the onerror
  // fallback, so a proxy outage costs sharpness, not the image.
  function thumb(url, width) {
    if (!url) return url;
    const [src, crop] = fullRes(url, width);
    return (
      "https://wsrv.nl/?url=" +
      encodeURIComponent(src) +
      `&w=${width}${crop}&output=webp&q=75`
    );
  }

  // Some hosts hand us a small resize of the art rather than the upload
  // itself. Eventbrite's og:image is a 460x230 imgix box (a portrait flyer
  // clips to 129x230) and Meetup's is 600px wide, so the proxy was upscaling
  // them into a blur. Point at the original and have wsrv redo the crop.
  // Returns [source url, extra wsrv params].
  function fullRes(url, width) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return [url, ""];
    }
    if (u.hostname === "secure.meetupstatic.com") {
      return [url.replace(/\/\d+_(\d+\.\w+)$/, "/highres_$1"), ""];
    }
    const q = u.searchParams;
    if (u.hostname !== "img.evbuc.com" || !q.has("w") || !q.has("h")) {
      return [url, ""];
    }
    // the path is the percent-encoded origin URL on cdn.evbuc.com
    const src = decodeURIComponent(u.pathname.slice(1));
    const rect = (q.get("rect") || "").split(",");
    // the organiser's own crop box; imgix then fits it inside w x h.
    // precrop, or wsrv resizes first and crops the shrunk image
    if (rect.length === 4 && rect.every((n) => /^\d+$/.test(n))) {
      const [x, y, cw, ch] = rect;
      return [src, `&cx=${x}&cy=${y}&cw=${cw}&ch=${ch}&precrop`];
    }
    if (q.get("fit") === "crop") {
      const h = Math.floor((width * q.get("h")) / q.get("w") + 0.5);
      let crop = `&h=${h}&fit=cover`;
      if (q.has("fp-x") && q.has("fp-y")) {
        crop += `&a=focal&fpx=${q.get("fp-x")}&fpy=${q.get("fp-y")}`;
      }
      return [src, crop];
    }
    // plain w/h is imgix's fit=clip: the whole image, natural aspect
    return [src, ""];
  }

  // Point an <img> at the proxied art, falling back to the original once
  // before handing over to the caller's give-up path (gradient placeholder,
  // drop the figure, …).
  // `sizes` opts into a srcset of THUMB_WIDTHS, so a phone fetches the art
  // at the width it paints rather than the largest one.
  function setThumb(img, url, width, onGiveUp, sizes) {
    // an explicit flag, not an img.src comparison: the DOM hands back a
    // resolved URL, so a mismatch there would retry the same dead image
    // forever
    let fellBack = false;
    img.onerror = () => {
      if (fellBack) return onGiveUp();
      fellBack = true;
      img.removeAttribute("srcset"); // or it would outrank the src below
      img.src = url; // proxy missed — try the organiser's CDN directly
    };
    if (sizes) {
      img.sizes = sizes;
      img.srcset = THUMB_WIDTHS.map((w) => `${thumb(url, w)} ${w}w`).join(", ");
    }
    img.src = thumb(url, width);
  }

  // Mirror of SPOTLIGHT_WIDTHS / SPOTLIGHT_SIZES in build_site.py. The strip
  // card is about two thirds of a phone's width; on desktop a quarter row.
  const THUMB_WIDTHS = [360, 480, 640, 800];
  const SPOTLIGHT_SIZES = "(max-width: 640px) 66vw, 270px";

  // Mirror of slugify_title() in scripts/build_site.py — keep the two in
  // step: a listing with no ticket page (a flyer shared in the community
  // chat) links to its own static page, whose slug the build reserves for
  // it first so the bare title slug is always right.
  function slugifyTitle(title) {
    let text = (title || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    text = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-{2,}/g, "-");
    text = text.replace(/^-+|-+$/g, "");
    if (text.length > 72) text = text.slice(0, 72).replace(/-+$/, "");
    return text || "event";
  }

  // Where a card goes: the ticket/details page, or for a chat-shared
  // listing without one, its page on this site (relative, so it works at
  // both the github.io subpath and the custom domain).
  // A listing's own page here (/e/<slug>/, from event-pages.json), where
  // the ticket link sits beside the details, the host's next dates and
  // more like it. One added since the last build has no page yet and
  // links straight out; a chat-shared flyer always has one, by title.
  let EVENT_PAGES = {};

  async function loadEventPages() {
    try {
      const resp = await fetch("event-pages.json", { cache: "no-cache" });
      if (resp.ok) EVENT_PAGES = await resp.json();
    } catch (_) {
      /* no map: cards link out, as they always did */
    }
  }

  function eventPage(e) {
    const slug = EVENT_PAGES[e.source + ":" + e.source_id];
    if (slug) return slug;
    return e.source_url ? null : slugifyTitle(e.title);
  }

  function eventHref(e) {
    const slug = eventPage(e);
    if (slug) return new URL("e/" + slug + "/", document.baseURI).toString();
    return withUtm(e.source_url);
  }

  // An outbound link opens a new tab and counts as a ticket click; one to
  // the listing's page here stays in the tab and counts as an open.
  function linkEvent(a, e, clickPrefix) {
    a.href = eventHref(e);
    const host = organizerSlug(e.organizer_name);
    if (eventPage(e)) {
      a.dataset.goatcounterClick = "open/" + clickPrefix + host;
    } else {
      a.target = "_blank";
      a.rel = "noopener";
      a.dataset.goatcounterClick = "out/" + clickPrefix + host;
    }
    // without this, count.js falls back to the link's innerHTML (the
    // whole card's markup) as the click's title
    a.dataset.goatcounterTitle = e.title || "";
  }

  // Tag outbound event links with UTM params so organisers can see
  // psyconnect referral traffic in their own analytics — londo has no
  // SITE.id and stays unchanged.
  function withUtm(url) {
    if (SITE.id !== "psyconnect" || !url) return url;
    try {
      const u = new URL(url);
      u.searchParams.set("utm_source", "psyconnect.london");
      u.searchParams.set("utm_medium", "referral");
      return u.toString();
    } catch {
      return url;
    }
  }

  const state = {
    events: [],
    view: "browse", // browse | tonight | map
    category: "all",
    topic: null, // one of TOPICS, or null for anything
    modality: null, // a slug from practices.json, or null
    vibe: null, // a trait key (see VIBES), or null
    lens: "all", // all | tech | beyond
    area: null, // central/north/east/south/west, or null for anywhere
    day: "7", // "7", "30", or a London YYYY-MM-DD
    freeOnly: false,
    query: "",
    surprise: null, // event shown by "surprise me"
    // Header-link landing: { kind: "topic"|"category", key } — intro + filter.
    // Not set when using chips/pills so landings stay a special entry path.
    landing: null,
    map: null,
    mapLoaded: false,
    mapPin: null, // the one kind of event the map key is showing, if picked
  };

  // Intent categories — the primary way in. Colors tint badges, pills
  // and placeholder gradients.
  const CATEGORIES = {
    move:    { label: "move",    color: "#e8836f", colorB: "#d96a9e" },
    connect: { label: "connect", color: "#e3c08d", colorB: "#e8836f" },
    expand:  { label: "expand",  color: "#9d7fd1", colorB: "#6f5bb5" },
    think:   { label: "think",   color: "#5fb5a2", colorB: "#3d8fa8" },
    make:    { label: "make",    color: "#d96a9e", colorB: "#9d7fd1" },
  };

  // Subject/scene labels assigned by enrichment (londo/enrich.py
  // TOPIC_VOCAB) — what an event is about, independent of its form.
  const TOPICS = SITE.topics || [
    "psychedelics", "consciousness", "connection & intimacy", "tech & ai",
    "startups & work", "arts & creativity", "music & sound",
    "nature & outdoors", "healing & wellbeing", "spirituality & ritual",
    "society & politics", "science & ideas",
  ];
  // static /t/<slug>/ pages + ?topic=<slug> landings — keep in step with
  // scripts/build_site.py TOPICS
  const TOPIC_SLUGS = {
    "psychedelics": "psychedelics",
    "consciousness": "consciousness",
    "connection & intimacy": "connection",
    "tech & ai": "tech-ai",
    "startups & work": "startups",
    "arts & creativity": "arts",
    "music & sound": "music",
    "nature & outdoors": "nature",
    "healing & wellbeing": "healing",
    "spirituality & ritual": "spirituality",
    "society & politics": "society",
    "science & ideas": "ideas",
  };
  // the tech / non-tech lens: which side of the tech divide to see
  const TECH_TOPICS = ["tech & ai", "startups & work"];

  // Warm intros for header-link landings (?topic= / ?category=).
  // Mirror tone of scripts/build_site.py CATEGORY_INTROS / TOPIC_INTROS.
  const LANDING_INTROS = {
    category: {
      move: {
        title: "move — body first",
        paras: [
          "Bodies first. These are the nights and mornings when London moves — ecstatic dance floors, 5Rhythms waves, yoga that feels like play, contact improv and everything in between.",
          "No performance required. Show up as you are, follow what feels good, and leave a little more awake than you arrived.",
        ],
      },
      connect: {
        title: "connect — real conversation",
        paras: [
          "For the people who miss real conversation. Circles, authentic relating, shared tables and soft socials where the point is each other — not networking, not small talk that goes nowhere.",
          "Come curious. Leave with a face you recognise next time.",
        ],
      },
      expand: {
        title: "expand — breath, ceremony, stillness",
        paras: [
          "Quiet rooms, deep breath, altered edges. Breathwork, meditation, sound baths, ceremony and the soft practices that open something wider than the usual week.",
          "In person, in London — chosen for presence, not spectacle.",
        ],
      },
      think: {
        title: "think — ideas in the room",
        paras: [
          "Salons, talks and long-form evenings for people who like their ideas with other humans in the room. Philosophy, AI, science, civic chat — without the webinar energy.",
          "Bring a question. Stay for the conversation after.",
        ],
      },
      make: {
        title: "make — hands busy",
        paras: [
          "Hands busy, mind quieter. Workshops, craft, song and making things together — the kind of evening where you leave with something you built, not just a ticket stub.",
          "No portfolio needed. Just show up ready to try.",
        ],
      },
    },
    topic: {
      psychedelics: {
        title: "psychedelics in london",
        paras: [
          "Talks, integration circles, community nights and careful conversations about plant medicine and psychedelic culture — education and connection, in person.",
          "A gentle way in if you're curious, and a place to land if you've already been out there.",
        ],
      },
      consciousness: {
        title: "consciousness",
        paras: [
          "Explorations of mind, awareness and the odd miracle of being awake. From contemplative evenings to lively salons — always with other people in the room.",
        ],
      },
      "connection & intimacy": {
        title: "connection & intimacy",
        paras: [
          "Spaces for relating with a bit more honesty. Circles, workshops and gatherings about friendship, intimacy and the courage to be seen.",
          "Come as you are. Leave a little less alone in the city.",
        ],
      },
      "tech & ai": {
        title: "tech & ai",
        paras: [
          "Builders, thinkers and the quietly obsessed — in-person nights about AI, tools and the future, without another Zoom grid.",
        ],
      },
      "startups & work": {
        title: "startups & work",
        paras: [
          "Founders, side projects and the people building things in London. Meetups and evenings that feel human, not like a pitch deck.",
        ],
      },
      "arts & creativity": {
        title: "arts & creativity",
        paras: [
          "Making, looking, listening. Creative gatherings for anyone who wants art in their week, not only on a gallery wall.",
        ],
      },
      "music & sound": {
        title: "music & sound",
        paras: [
          "Sound baths, live rooms, shared listening and the evenings where music is the medicine. Ears open, phones down if you can.",
        ],
      },
      "nature & outdoors": {
        title: "nature & outdoors",
        paras: [
          "Parks, walks and outdoor rituals — London still has green edges if you know where to look. Come for the sky and the company.",
        ],
      },
      "healing & wellbeing": {
        title: "healing & wellbeing",
        paras: [
          "Gentle practices for nervous systems that live in a loud city. Bodywork, breath, rest and care — in person, at a human pace.",
        ],
      },
      "spirituality & ritual": {
        title: "ceremony & spirituality",
        paras: [
          "Ceremony, ritual and the sacred ordinary. Cacao, prayer, seasonal gatherings and rooms held with intention.",
          "You don't need a fixed belief — only a little openness.",
        ],
      },
      "society & politics": {
        title: "society & politics",
        paras: [
          "Civic conversation without the shouty timeline. Evenings about how we live together, face to face.",
        ],
      },
      "science & ideas": {
        title: "science & ideas",
        paras: [
          "Curiosity as a social sport. Talks and salons where science and big ideas get a pint and a good audience.",
        ],
      },
    },
  };

  // Deterministic placeholder gradient for events without an image.
  const GRADIENTS = [
    ["#4f46e5", "#9333ea"], ["#0891b2", "#2563eb"], ["#059669", "#0d9488"],
    ["#d97706", "#dc2626"], ["#db2777", "#9333ea"], ["#475569", "#1e293b"],
  ];

  const PICK_THRESHOLD = 75; // quality_score at or above ⇒ "✦ pick"
  // everything works within a 30-day window: the fetch, the date strip,
  // and the widest day-range tick
  const HORIZON_DAYS = 30;

  // ---------- data ----------

  // The first load stops at HORIZON_DAYS so the page stays quick; what
  // lies past it is a second request, made only when someone asks for it
  // (the "further ahead" button, a search, or a day=all / far-off date URL).
  function horizonDate() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return new Date(today.getTime() + HORIZON_DAYS * 864e5);
  }

  function fetchEvents() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return queryEvents(
      `&start_at=gte.${today.toISOString()}` +
        `&start_at=lte.${horizonDate().toISOString()}`
    );
  }

  function fetchLaterEvents() {
    return queryEvents(`&start_at=gt.${horizonDate().toISOString()}`);
  }

  async function queryEvents(range) {
    // keep events visible for sources whose scrape succeeded recently;
    // drop rows not re-confirmed within 3 days (likely cancelled/removed)
    const staleCutoff = new Date(Date.now() - 3 * 864e5).toISOString();

    const params = new URLSearchParams({
      select: "*",
      order: "start_at.asc",
      limit: "1000",
    });
    const url =
      `${SUPABASE_URL}/rest/v1/events?${params}` +
      range +
      `&duplicate_of=is.null` +
      `&is_online=eq.false` + // in-person only
      `&last_seen_at=gte.${staleCutoff}` +
      `&hidden=is.false`;

    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });
    if (!res.ok) throw new Error(`Supabase request failed (${res.status})`);
    return res.json();
  }

  // Installed iOS PWAs often launch/resume before the network stack is ready,
  // so the very first fetch throws "Load failed". Don't surrender on attempt
  // one — retry a few times with growing backoff before showing an error.
  async function fetchEventsWithRetry(attempts = 4) {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fetchEvents();
      } catch (err) {
        lastErr = err;
        if (i < attempts - 1) {
          await new Promise((r) => window.setTimeout(r, 500 * (i + 1)));
        }
      }
    }
    throw lastErr;
  }

  // Past-the-horizon events, fetched once and merged into state.events.
  // Concurrent callers share the one request; a failure clears it so the
  // next ask tries again.
  let laterLoaded = false;
  let laterPromise = null;
  function ensureLater() {
    if (laterLoaded) return Promise.resolve();
    if (!laterPromise) {
      laterPromise = fetchLaterEvents()
        .then((rows) => {
          const seen = new Set(
            state.events.map((e) => `${e.source}:${e.source_id}`)
          );
          const extra = rows.filter(
            (e) => siteMatch(e) && !seen.has(`${e.source}:${e.source_id}`)
          );
          state.events = state.events.concat(extra);
          laterLoaded = true;
        })
        .finally(() => {
          laterPromise = null;
        });
    }
    return laterPromise;
  }

  // A URL that points past the first load's window: everything ahead, or a
  // date beyond the horizon.
  function wantsLater() {
    if (state.day === "all" || state.query.trim()) return true;
    if (/^\d{4}-\d{2}-\d{2}$/.test(state.day))
      return new Date(state.day + "T00:00:00") > horizonDate();
    return false;
  }

  // ---------- time helpers ----------

  function londonDate(d) {
    // YYYY-MM-DD in Europe/London
    return new Date(d).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  }

  function londonHour(d) {
    return Number(
      new Date(d).toLocaleTimeString("en-GB", {
        hour: "numeric",
        hour12: false,
        timeZone: "Europe/London",
      })
    );
  }

  // ---------- filtering ----------

  function isTech(e) {
    return (e.topics || []).some((t) => TECH_TOPICS.includes(t));
  }

  // All-day events stay visible all day (no single "start" to have
  // passed); everything else disappears once its start time is behind us.
  function hasStarted(e) {
    if (e.is_all_day) return false;
    return new Date(e.start_at).getTime() < Date.now();
  }

  // Our own events (SITE.featured.organizers) are always in, whatever
  // the filter or enrichment says — it's our site.
  function isOurs(e) {
    const org = (e.organizer_name || "").toLowerCase();
    return ((SITE.featured || {}).organizers || []).some(
      (o) => org === o.toLowerCase()
    );
  }

  // Hand-picked trusted third-party organisers/series (SITE.curated) —
  // like isOurs(), these bypass the topic/category filter: they're chosen
  // by source, not by enrichment heuristics. They do NOT bypass the
  // exclude lists — siteMatch runs isExcluded first, and curated.exclude
  // drops known off-brand series from otherwise-trusted organisers
  // (e.g. Numinity's weekly running club).
  function isCurated(e) {
    if (!SITE.curated) return false;
    const org = (e.organizer_name || "").toLowerCase();
    const title = (e.title || "").toLowerCase();
    if (
      (SITE.curated.exclude || []).some((t) => title.includes(t.toLowerCase()))
    ) {
      return false;
    }
    if (
      (SITE.curated.organizers || []).some((o) => org === o.toLowerCase())
    ) {
      return true;
    }
    return (SITE.curated.titleMatches || []).some((t) =>
      title.includes(t.toLowerCase())
    );
  }

  // Exclude terms match the title/organizer/tags only, and only at the start
  // of a word. Descriptions are long prose, so a bare substring over them
  // deletes on-brand events by accident — "founder of Om Being" in a cacao
  // ceremony blurb was hitting the "founder" term meant for startup nights.
  // Left boundary only: it still catches plural forms ("founders meet up",
  // "london startups") while sparing "remedy" from the "emed" term.
  const excludeRes = ((SITE.filter && SITE.filter.exclude) || []).map(
    (term) => new RegExp("(^|[^a-z0-9])" + escapeRe(term))
  );

  // excludeText: same word-start matching, but the description counts too.
  // Only for terms distinctive enough that a mention in the blurb really
  // does mean the event is off-brand (e.g. "shibari").
  const excludeTextRes = ((SITE.filter && SITE.filter.excludeText) || []).map(
    (term) => new RegExp("(^|[^a-z0-9])" + escapeRe(term))
  );

  function isExcluded(e) {
    if (!excludeRes.length && !excludeTextRes.length) return false;
    const hay = [e.title, e.organizer_name, (e.tags || []).join(" ")]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (excludeRes.some((re) => re.test(hay))) return true;
    if (!excludeTextRes.length) return false;
    const deepHay = (hay + " " + (e.description || "")).toLowerCase();
    return excludeTextRes.some((re) => re.test(deepHay));
  }

  // A filtered site (SITE.filter) only ever sees its slice of the table:
  // category in the list, or any topic overlapping — minus anything the
  // exclude terms catch (sports mis-tags, tech hackathons that pick up
  // "healing & wellbeing", etc.).
  // Tech/startup topics alone never admit an event unless a stronger scene
  // topic is also present (or category is expand).
  function siteMatch(e) {
    if (isOurs(e)) return true;
    if (!SITE.filter) return true;
    // exclude terms outrank curation: a trusted organiser's off-brand
    // series (run clubs, socials) must not ride in on the organiser's name
    if (isExcluded(e)) return false;
    if (isCurated(e)) return true;

    const topics = e.topics || [];
    const techish = ["tech & ai", "startups & work"];
    const strongScene = [
      "psychedelics",
      "consciousness",
      "spirituality & ritual",
      "connection & intimacy",
    ];
    // "healing & wellbeing" + tech is how health hackathons leak in
    if (
      topics.some((t) => techish.includes(t)) &&
      !topics.some((t) => strongScene.includes(t)) &&
      e.category !== "expand"
    ) {
      return false;
    }

    if ((SITE.filter.categories || []).includes(e.category)) return true;
    return topics.some((t) => (SITE.filter.topics || []).includes(t));
  }

  // The practice chips: cacao, breathwork, 5Rhythms and the rest. The
  // definitions are built into practices.json by scripts/build_site.py —
  // the same table its /p/<slug>/ pages are built from, filtered to the
  // ones this site has the listings for.
  let PRACTICES = [];
  // the explore tiles' line icons, by practice slug or topic name
  let ICONS = {};

  async function loadPractices() {
    await Promise.all([
      fetchJson("practices.json").then((v) => v && (PRACTICES = v)),
      fetchJson("icons.json").then((v) => v && (ICONS = v)),
    ]);
  }

  async function fetchJson(path) {
    try {
      const resp = await fetch(path, { cache: "no-cache" });
      return resp.ok ? await resp.json() : null;
    } catch (_) {
      return null; /* the chips are an extra; the listing must not wait on them */
    }
  }

  // An icon for a chip, or null. The paths come from our own build
  // (EXPLORE_ICONS in scripts/build_site.py), so innerHTML is safe.
  function iconSvg(key) {
    const paths = ICONS[key];
    if (!paths) return null;
    const span = document.createElement("span");
    span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
    return span.firstChild;
  }

  // £7.50, not £7.5 — mirror of _pounds() in scripts/build_site.py
  function pounds(n) {
    const v = Number(n);
    return Number.isInteger(v) ? `£${v}` : `£${v.toFixed(2)}`;
  }

  function practiceSpec(slug) {
    return PRACTICES.find((p) => p.slug === slug);
  }

  // Mirror of practice_match() in scripts/build_site.py — keep the two in
  // step, or a chip and the page behind it would disagree about what
  // counts. Terms hit title/organizer/tags at the start of a word; only
  // the deep phrases are trusted against the description.
  function practiceMatch(e, spec) {
    const tags = spec.tags === false ? "" : (e.tags || []).join(" ");
    const hay = [e.title, e.organizer_name, tags]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const hits = (text, terms) =>
      (terms || []).some((term) =>
        new RegExp("(^|[^a-z0-9])" + escapeRe(term)).test(text)
      );
    if (hits(hay, spec.exclude)) return false;
    if (hits(hay, spec.terms)) return true;
    return hits((e.description || "").toLowerCase(), spec.deep);
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function baseFilter(e) {
    // the day is the strip's, applied by browseEvents as the window
    return filtersExcept(e, null);
  }

  // The day window on its own, so a facet can count against exactly the
  // window the grid is about to draw. A live search deliberately ignores
  // the day (see browseEvents), and so do the counts.
  function inDayWindow(e) {
    if (state.query.trim()) return true;
    return matchesDay(e, state.day);
  }

  function browseEvents() {
    // when searching, scan all loaded events (the later ones are fetched
    // as the search starts) — the day filter would hide too much
    if (state.query.trim()) {
      return state.events.filter((e) => baseFilter(e) && !hasStarted(e));
    }
    return state.events.filter((e) => {
      if (!baseFilter(e) || hasStarted(e)) return false;
      return inDayWindow(e);
    });
  }

  function tonightEvents() {
    const now = Date.now();
    const today = londonDate(now);
    return state.events.filter((e) => {
      if (!baseFilter(e)) return false;
      if (londonDate(e.start_at) !== today) return false;
      if (e.is_all_day) return true;
      return new Date(e.start_at).getTime() >= now - 30 * 60000;
    });
  }

  function mapEvents() {
    // same filter set as browse (category, area, day, free, search) —
    // the map is just another way of looking at the current selection
    return browseEvents().filter(
      (e) => e.latitude != null && e.longitude != null
    );
  }

  function haystack(e) {
    return [
      e.title,
      e.description,
      e.hook,
      e.venue_name,
      e.organizer_name,
      (e.tags || []).join(" "),
      (e.topics || []).join(" "),
      (e.traits || []).join(" "),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  }

  function matchesQuery(e, q) {
    const text = haystack(e);
    // 1-2 char queries match whole words only ("ai" shouldn't match "air")
    if (q.length <= 2) {
      return new RegExp(`(^|[^a-z0-9])${escapeRe(q)}([^a-z0-9]|$)`, "i").test(text);
    }
    if (text.includes(q)) return true;
    // plural-insensitive: "psychedelics" should match "psychedelic"
    return q.endsWith("s") && text.includes(q.slice(0, -1));
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // count.js's bind_events() only ever scans the DOM once, right when the
  // script finishes loading — long before Supabase data arrives and cards
  // exist. Re-running it after every card render is how a SPA is meant to
  // pick up new [data-goatcounter-click] elements; it's a no-op for
  // already-bound ones (checks dataset.goatcounterBound itself).
  function rebindClickTracking() {
    if (window.goatcounter && window.goatcounter.bind_events)
      window.goatcounter.bind_events();
  }

  // GoatCounter click path for an outbound ticket link, grouped by
  // organiser so the dashboard shows what actually converts. Mirror of
  // build_site.py's about_page-adjacent organiser slugging — kept
  // deliberately trivial (no need for the full title-slug machinery).
  function organizerSlug(name) {
    return (
      (name || "unknown")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") || "unknown"
    );
  }

  // ---------- controls ----------

  // ---------- controls ----------

  function renderWeekStrip() {
    const strip = document.getElementById("week-strip");
    const cells = [];
    const now = new Date();
    const fmt = (d, opts) =>
      d
        .toLocaleDateString("en-GB", { ...opts, timeZone: "Europe/London" })
        .toLowerCase();
    for (let i = 0; i < HORIZON_DAYS; i++) {
      const d = new Date(now.getTime() + i * 864e5);
      const key = londonDate(d);
      if (i === 0) cells.push(tick("today", fmt(d, { weekday: "short" }), key));
      else if (i === 1)
        cells.push(tick("tmrw", fmt(d, { weekday: "short" }), key));
      else
        cells.push(
          tick(fmt(d, { weekday: "short" }), fmt(d, { day: "numeric" }), key)
        );
    }
    strip.replaceChildren(...cells);
    syncDayTicks(); // include the pinned 7/30 ticks on first paint

    function tick(main, sub, key) {
      const btn = document.createElement("button");
      btn.className = "tick" + (key === state.day ? " cursor" : "");
      btn.dataset.day = key;
      btn.appendChild(document.createTextNode(main));
      const small = document.createElement("small");
      small.textContent = sub;
      btn.appendChild(small);
      btn.addEventListener("click", () => {
        state.day = key;
        state.surprise = null;
        syncDayTicks();
        renderWithoutCardAnim();
        scrollToEvents();
      });
      return btn;
    }
  }

  // A live search reaches past the chosen day (see browseEvents), so nothing
  // in the strip is selected while one is running — leaving "tue" lit over a
  // list of results four weeks out just misreports what you're looking at.
  function syncDayTicks() {
    const searching = !!state.query.trim();
    document.querySelectorAll(".tick").forEach((t) => {
      const on = !searching && t.dataset.day === state.day;
      t.classList.toggle("cursor", on);
      t.setAttribute("aria-pressed", String(on));
    });
    document
      .querySelector(".ticker-shell")
      .classList.toggle("standing-by", searching);
  }

  // ---------- refinements: what / modality / vibe ----------
  //
  // Most people come to see what's on, so the date strip and search are
  // the whole resting state and these three live behind the filters
  // button. Single-select: tapping the lit chip clears it. An option
  // with nothing behind it in the current window is dimmed rather than
  // hidden — a chip that vanished mid-scan would be worse — and it's
  // counted against the rest of the bench, minus this facet's own
  // choice, so it never counts past an active search or a lit "free".

  const VIBES = [
    ["beginner-friendly", "beginner-friendly"],
    ["ceremony", "ceremony"],
    ["small-group", "small group"],
    ["music", "live music & sound"],
    ["workshop", "workshop"],
    ["embodied", "embodied"],
    ["talky", "talks & discussion"],
    ["daytime", "daytime"],
    ["late-night", "late night"],
    ["touch-based", "touch-based"],
    ["outdoors", "outdoors"],
    ["sober", "sober"],
  ];

  // The day values the strip writes are a date or "7"/"30"; a URL may
  // still carry the words the dropdown introduced.
  function dayRange(day) {
    const startOfToday = new Date(londonDate(new Date()) + "T00:00:00");
    const dayMs = 864e5;
    if (day === "today") return [+startOfToday, +startOfToday + dayMs];
    if (day === "tomorrow")
      return [+startOfToday + dayMs, +startOfToday + 2 * dayMs];
    if (day === "weekend") {
      // Saturday and Sunday of the week we're in; on a Sunday, today
      const dow = startOfToday.getDay(); // 0 Sun … 6 Sat
      const toSat = dow === 0 ? -1 : 6 - dow;
      const sat = +startOfToday + toSat * dayMs;
      return [sat, sat + 2 * dayMs];
    }
    return null;
  }

  function isKnownDay(day) {
    return (
      ["today", "tomorrow", "weekend", "7", "30", "all"].includes(day) ||
      /^\d{4}-\d{2}-\d{2}$/.test(day)
    );
  }

  function matchesDay(e, day) {
    if (day === "all") return true;
    if (day === "7" || day === "30")
      return new Date(e.start_at).getTime() <= Date.now() + Number(day) * 864e5;
    const range = dayRange(day);
    if (range) {
      const t = new Date(e.start_at).getTime();
      return t >= range[0] && t < range[1];
    }
    return londonDate(e.start_at) === day;
  }

  // A parent modality takes its children too: picking ecstatic dance
  // includes the 5Rhythms nights.
  function modalityMatch(e, slug) {
    const spec = practiceSpec(slug);
    if (spec && practiceMatch(e, spec)) return true;
    return PRACTICES.some(
      (p) => p.parent === slug && practiceMatch(e, p)
    );
  }

  const FACETS = {
    topic: {
      state: "topic",
      legend: "what",
      test: (e, v) => (e.topics || []).includes(v),
      options: () =>
        TOPICS.filter((t) =>
          state.events.some((e) => (e.topics || []).includes(t))
        ).map((t) => ({ value: t, label: t })),
    },
    // Sites with the compass dial (londo) choose the area there; the rest
    // get it as a chip row. It's on the bench either way, so the test
    // still applies when the dial set it.
    area: {
      state: "area",
      legend: "where",
      test: (e, v) => e.area === v,
      options: () =>
        FEATURES.compass === false
          ? AREAS.filter((a) => state.events.some((e) => e.area === a)).map(
              (a) => ({ value: a, label: a })
            )
          : [],
    },
    modality: {
      state: "modality",
      legend: "modality",
      test: modalityMatch,
      options: () =>
        PRACTICES.filter((p) => !p.parent).flatMap((p) => [
          { value: p.slug, label: p.label },
          ...PRACTICES.filter((c) => c.parent === p.slug).map((c) => ({
            value: c.slug,
            label: c.label,
            child: true,
          })),
        ]),
    },
    vibe: {
      state: "vibe",
      legend: "vibe",
      test: (e, v) => (e.traits || []).includes(v),
      options: () =>
        VIBES.filter(
          ([key]) =>
            state.events.filter((e) => (e.traits || []).includes(key))
              .length >= 5
        ).map(([key, label]) => ({ value: key, label })),
    },
  };

  // Everything on the bench except one facet, so that facet can count
  // honestly against the rest.
  function filtersExcept(e, skip) {
    if (state.category !== "all" && e.category !== state.category) return false;
    if (state.lens === "tech" && !isTech(e)) return false;
    if (state.lens === "beyond" && isTech(e)) return false;
    if (state.freeOnly && !e.is_free) return false;
    const q = state.query.trim().toLowerCase();
    if (q && !matchesQuery(e, q)) return false;
    for (const [name, facet] of Object.entries(FACETS)) {
      if (name === skip) continue;
      const value = state[facet.state];
      if (value && !facet.test(e, value)) return false;
    }
    return true;
  }

  function renderFilters() {
    const panel = document.getElementById("filters-panel");
    const rows = [];
    for (const [name, facet] of Object.entries(FACETS)) {
      const items = facet.options();
      if (!items.length) continue;
      const row = document.createElement("div");
      row.className = "facet-row";
      row.dataset.facet = name;

      const legend = document.createElement("span");
      legend.className = "legend facet-legend";
      legend.textContent = facet.legend;
      row.appendChild(legend);

      const chips = document.createElement("div");
      chips.className = "facet-chips";
      // no "anything" chip: an unlit row already means anything, and
      // tapping the lit chip clears it (it wears a × to say so)
      // where → the same selection on a map, leading the row
      if (name === "area" && FEATURES.map !== false) chips.appendChild(mapChip());
      for (const item of items)
        chips.appendChild(
          chip(name, facet, item.value, item.label, item.child)
        );
      row.appendChild(chips);
      rows.push(row);
    }
    // "clear all" lives in the panel's markup — keep it below the rows
    const foot = panel.querySelector(".filters-foot");
    panel.replaceChildren(...rows, ...(foot ? [foot] : []));
    document.getElementById("filters-toggle").hidden = !rows.length;
    renderPracticeRail();
    syncFilters();

    // psyconnect's homepage rail: one icon pill per practice, a shortcut
    // to the modality row of the panel. Children (5Rhythms) stay in the
    // panel, under their parent.
    function renderPracticeRail() {
      const rail = document.getElementById("practice-rail");
      if (!rail) return;
      // the markup leaves it showing (to hold its height), so switching
      // the feature off has to hide it here
      if (!FEATURES.practiceRail) {
        rail.hidden = true;
        return;
      }
      const pills = PRACTICES.filter((p) => !p.parent).map((p) => {
        const btn = chip("modality", FACETS.modality, p.slug, p.label);
        btn.dataset.goatcounterClick = `rail/${p.slug}`;
        return btn;
      });
      rail.replaceChildren(...pills);
      rail.hidden = !pills.length;
      // the right-edge fade says "more this way"; drop it once there's none
      const atEnd = () =>
        rail.classList.toggle(
          "at-end",
          rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4
        );
      rail.onscroll = atEnd;
      atEnd();
    }

    function mapChip() {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "token token-map";
      btn.id = "filters-map";
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>map<span class="token-count"></span>';
      btn.addEventListener("click", () => {
        toggleFilters(false);
        openMap();
      });
      return btn;
    }

    function chip(name, facet, value, label, child) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "token" + (child ? " token-child" : "");
      btn.dataset.facet = name;
      btn.dataset.value = value;
      btn.textContent = label;
      const icon =
        name === "modality" || name === "topic" ? iconSvg(value) : null;
      if (icon) {
        btn.classList.add("token-icon");
        btn.prepend(icon);
      }
      btn.addEventListener("click", () => {
        clearLanding();
        // tapping the lit chip clears the facet
        state[facet.state] = state[facet.state] === value ? null : value || null;
        state.surprise = null;
        renderWithoutCardAnim();
      });
      return btn;
    }
  }

  // Counts still decide what's a dead end; the number itself stays off
  // the screen. Runs from render(), so it always describes the list
  // about to be drawn.
  function syncFilters() {
    let active = 0;
    for (const [name, facet] of Object.entries(FACETS)) {
      const chosen = state[facet.state];
      // only what the panel shows counts toward its badge (londo's
      // compass sets area from outside it)
      if (chosen && document.querySelector(`#filters-panel .facet-row[data-facet="${name}"]`))
        active += 1;
      document
        .querySelectorAll(
          `:is(#filters-panel, #practice-rail) .token[data-facet="${name}"]`
        )
        .forEach((t) => {
          const value = t.dataset.value;
          const lit = value ? chosen === value : !chosen;
          t.classList.toggle("lit", lit);
          t.setAttribute("aria-pressed", String(lit));
          if (!value) return;
          const n = state.events.filter(
            (e) =>
              !hasStarted(e) &&
              inDayWindow(e) &&
              facet.test(e, value) &&
              filtersExcept(e, name)
          ).length;
          t.classList.toggle("spent", n === 0);
          t.title = n ? `${n} in this window` : "nothing in this window";
        });
    }
    // the map chip says how many of these have a pin — not every listing
    // does, so a bare "map" would promise the whole list
    const mapBtn = document.getElementById("filters-map");
    if (mapBtn) {
      const n = mapEvents().length;
      mapBtn.querySelector(".token-count").textContent = n;
      mapBtn.title = n ? `${n} of these on the map` : "none of these has a location to pin";
      mapBtn.classList.toggle("spent", n === 0);
    }
    // the wider look is offered from inside the panel too, unless the
    // strip is already on it
    document.getElementById("filters-expand").hidden = state.day === "30";
    const toggle = document.getElementById("filters-toggle");
    toggle.querySelector(".filters-count").textContent = active
      ? `(${active})`
      : "";
    toggle.classList.toggle("lit", active > 0);
    renderPracticeGuide();
  }

  function toggleFilters(open) {
    const panel = document.getElementById("filters-panel");
    const toggle = document.getElementById("filters-toggle");
    const show = open === undefined ? panel.hidden : open;
    panel.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
    // on phones each row is a swipeable rail: bring any lit chip into view
    // so a choice made earlier isn't hiding off the right edge
    if (show)
      panel.querySelectorAll(".facet-chips .token.lit").forEach((t) => {
        const rail = t.parentElement;
        if (rail.scrollWidth > rail.clientWidth)
          rail.scrollLeft = Math.max(0, t.offsetLeft - 24);
      });
  }

  function renderPracticeGuide() {
    const line = document.getElementById("practice-guide");
    if (!state.modality) {
      line.hidden = true;
      return;
    }
    const spec = practiceSpec(state.modality);
    if (!spec || location.protocol === "file:") {
      line.hidden = true;
      return;
    }
    const a = document.createElement("a");
    a.href = new URL(
      `p/${spec.slug}/`,
      document.baseURI
    ).toString();
    a.textContent = `read about ${spec.title.toLowerCase()}`;
    a.dataset.goatcounterClick = `practice/${spec.slug}`;
    line.replaceChildren(document.createTextNode("new to this? "), a);
    line.hidden = false;
  }

  function maybeShowEnrichedControls() {
    // These instruments only make sense once events are classified.
    const withCategory = state.events.filter((e) => e.category).length;
    if (withCategory >= 5 && FEATURES.categoryPills !== false)
      document.getElementById("category-pills").hidden = false;
    const withArea = state.events.filter((e) => e.area).length;
    if (withArea >= 5 && FEATURES.compass !== false)
      document.getElementById("compass-unit").hidden = false;
    if (FEATURES.lens !== false && state.events.some((e) => (e.topics || []).length)) {
      document.getElementById("lens-unit").hidden = false;
      setLens(state.lens);
    }
    renderFilters();
  }

  function setLens(lens) {
    state.lens = lens;
    document.querySelectorAll("#lens-toggle .lens-stop").forEach((b) => {
      const on = b.dataset.lens === lens;
      b.classList.toggle("lit", on);
      b.setAttribute("aria-checked", String(on));
    });
  }

  const AREAS = ["central", "north", "east", "south", "west"];
  const AREA_LABELS = {
    all: "anywhere in london",
    north: "north london",
    east: "east london",
    south: "south london",
    west: "west london",
    central: "central london",
  };

  function syncCompass() {
    document
      .querySelectorAll("#compass .zone")
      .forEach((z) => z.classList.toggle("lit", z.dataset.area === state.area));
    document.getElementById("area-readout").textContent =
      AREA_LABELS[state.area] || AREA_LABELS.all;
  }

  // let mouse users drag (and flick) the horizontal tapes — touch
  // already scrolls natively
  function enableDragScroll(el) {
    let down = false, moved = false;
    let startX = 0, startLeft = 0, lastX = 0, lastT = 0, vel = 0, raf;
    el.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType !== "mouse") return;
      down = true;
      moved = false;
      startX = lastX = ev.clientX;
      startLeft = el.scrollLeft;
      lastT = performance.now();
      vel = 0;
      cancelAnimationFrame(raf);
    });
    window.addEventListener("pointermove", (ev) => {
      if (!down) return;
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;
      el.scrollLeft = startLeft - dx;
      const t = performance.now();
      vel = (ev.clientX - lastX) / Math.max(1, t - lastT);
      lastX = ev.clientX;
      lastT = t;
    });
    window.addEventListener("pointerup", () => {
      if (!down) return;
      down = false;
      let speed = -vel * 14; // carry the release velocity into a glide
      const glide = () => {
        if (Math.abs(speed) < 0.4) return;
        el.scrollLeft += speed;
        speed *= 0.92;
        raf = requestAnimationFrame(glide);
      };
      glide();
    });
    // a drag shouldn't also press whatever it started on
    el.addEventListener(
      "click",
      (ev) => {
        if (!moved) return;
        ev.stopPropagation();
        ev.preventDefault();
        moved = false;
      },
      true
    );
  }

  // drift the topic tape gently until first touch — a quiet hint that
  // there's more to the right
  function topicKeyFromSlug(slug) {
    if (!slug) return null;
    const s = slug.toLowerCase();
    for (const [key, val] of Object.entries(TOPIC_SLUGS)) {
      if (val === s) return key;
    }
    // also accept the raw topic key (encoded)
    if (TOPICS.includes(slug)) return slug;
    return null;
  }

  function clearLanding({ keepUrl } = {}) {
    state.landing = null;
    if (!keepUrl && (location.search || "").length > 1) {
      const path = location.pathname + (location.hash || "");
      history.replaceState(null, "", path);
    }
  }

  // Header tagline landings: /?topic=psychedelics or /?category=expand.
  // Only a bare single-topic/category URL is a landing (intro + 30 days);
  // anything carrying day/q/free came from syncUrl — a shared filter state —
  // and restores as a plain filter instead.
  function applyLandingFromUrl() {
    const params = new URLSearchParams(location.search);
    if (params.has("day") || params.has("q") || params.has("free"))
      return false;
    const topicSlug = params.get("topic");
    const cat = params.get("category");
    if (topicSlug) {
      const key = topicKeyFromSlug(topicSlug);
      if (key && TOPICS.includes(key)) {
        state.landing = { kind: "topic", key };
        state.topic = key;
        state.category = "all";
        state.day = "30";
        return true;
      }
    }
    if (cat && CATEGORIES[cat]) {
      state.landing = { kind: "category", key: cat };
      state.category = cat;
      state.topic = null;
      state.day = "30";
      return true;
    }
    return false;
  }

  // Restore any non-landing filter state a shared URL carries. Runs after
  // applyLandingFromUrl so a landing's forced day=30 loses to an explicit
  // day param.
  function applyStateFromUrl() {
    const params = new URLSearchParams(location.search);
    const q = params.get("q");
    if (q) {
      state.query = q;
      document.getElementById("search").value = q;
    }
    if (params.get("free") === "1") {
      state.freeOnly = true;
      document.getElementById("free-toggle").checked = true;
    }
    const day = params.get("day");
    if (day && isKnownDay(day)) state.day = day;
    if (!state.landing) {
      // the first of a comma-separated list: links shared before the
      // bench went single-select still open on something sensible
      const key = topicKeyFromSlug((params.get("topic") || "").split(",")[0]);
      if (key && TOPICS.includes(key)) state.topic = key;
      // "practice" was this facet's first name — keep reading it
      const modality = (
        params.get("modality") ||
        params.get("practice") ||
        ""
      ).split(",")[0];
      if (modality) state.modality = modality;
      const vibe = params.get("vibe");
      if (vibe && VIBES.some(([k]) => k === vibe)) state.vibe = vibe;
      const area = params.get("area");
      if (area && AREAS.includes(area)) state.area = area;
      const cat = params.get("category");
      if (cat && CATEGORIES[cat]) state.category = cat;
    }
  }

  // Mirror the current filters into the query string (replaceState — no
  // history spam) so a filtered view can be shared or bookmarked. Landings
  // own their URL (?topic= intro pages), and file:// previews can't
  // replaceState a query string, so both are left alone.
  function syncUrl() {
    if (location.protocol === "file:" || state.landing) return;
    const params = new URLSearchParams();
    if (state.topic)
      params.set("topic", TOPIC_SLUGS[state.topic] || state.topic);
    if (state.modality) params.set("modality", state.modality);
    if (state.vibe) params.set("vibe", state.vibe);
    if (state.area) params.set("area", state.area);
    if (state.category !== "all") params.set("category", state.category);
    if (state.day !== "7") params.set("day", state.day);
    if (state.freeOnly) params.set("free", "1");
    const q = state.query.trim();
    if (q) params.set("q", q);
    // campaign tags (a shared or emailed link) stay put: signup.js and
    // analytics read them after this first runs
    for (const [k, v] of new URLSearchParams(location.search))
      if (k.startsWith("utm_")) params.set(k, v);
    // a bare ?topic=/?category= URL is a landing (intro page) on load; pin
    // the day so a chip-filtered view reloads as the same plain filter
    if ((params.has("topic") || params.has("category")) && !params.has("day"))
      params.set("day", state.day);
    const qs = params.toString();
    const url = location.pathname + (qs ? "?" + qs : "") + (location.hash || "");
    try {
      history.replaceState(null, "", url);
    } catch (_) {
      /* sandboxed contexts can refuse — the UI works without the URL */
    }
  }

  function landingCopy() {
    if (!state.landing) return null;
    const { kind, key } = state.landing;
    const pack = (LANDING_INTROS[kind] || {})[key];
    if (pack) return pack;
    return {
      title: key,
      paras: [`In-person ${key} gatherings in London.`],
    };
  }

  function renderLandingIntro() {
    const copy = landingCopy();
    if (!copy) return null;
    const head = document.createElement("header");
    head.className = "landing-intro";

    const kicker = document.createElement("p");
    kicker.className = "landing-kicker";
    kicker.textContent = "in person · london";
    head.appendChild(kicker);

    const h2 = document.createElement("h2");
    h2.className = "landing-title";
    h2.textContent = copy.title;
    head.appendChild(h2);

    for (const text of copy.paras || []) {
      const p = document.createElement("p");
      p.className = "landing-lead";
      p.textContent = text;
      head.appendChild(p);
    }

    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "landing-clear";
    clear.textContent = "show everything";
    clear.addEventListener("click", () => {
      clearLanding();
      state.category = "all";
      state.topic = null;
      state.day = "7";
      document
        .querySelectorAll("#category-pills .key")
        .forEach((k) =>
          k.classList.toggle("lit", k.dataset.category === "all")
        );
      render();
    });
    head.appendChild(clear);
    return head;
  }

  function resetFilters() {
    clearLanding();
    state.category = "all";
    state.topic = null;
    state.modality = null;
    state.vibe = null;
    state.area = null;
    state.day = "7";
    state.freeOnly = false;
    state.query = "";
    state.surprise = null;
    document.getElementById("search").value = "";
    document.getElementById("free-toggle").checked = false;
    document
      .querySelectorAll("#category-pills .key")
      .forEach((k) => k.classList.toggle("lit", k.dataset.category === "all"));
    setLens("all");
    syncCompass();
    toggleFilters(false);
    render();
  }

  function renderLastUpdated() {
    const latest = state.events.reduce(
      (max, e) => (e.last_seen_at > max ? e.last_seen_at : max),
      ""
    );
    if (!latest) return;
    const el = document.getElementById("last-updated");
    el.textContent = `events last updated ${relativeTime(new Date(latest))}`;
    el.title = new Date(latest).toLocaleString("en-GB", {
      timeZone: "Europe/London",
    });
    el.hidden = false;
  }

  function relativeTime(date) {
    const mins = Math.round((Date.now() - date.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    const days = Math.round(hours / 24);
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }

  // ---------- rendering ----------

  function setView(view) {
    // map can be hidden per-site (FEATURES.map: false) without killing
    // the tonight/browse tabs
    if (view === "map" && FEATURES.map === false) view = "browse";
    state.view = view;
    state.surprise = null;
    document
      .querySelectorAll(".view-key")
      .forEach((k) => k.classList.toggle("lit", k.dataset.view === view));
    countView(view);
    render();
  }

  // Screen readers get told when the grid repaints — the visual swap is
  // otherwise silent. Lazily created: it's plumbing, not shell markup.
  function announceResults(count) {
    let el = document.getElementById("results-status");
    if (!el) {
      el = document.createElement("p");
      el.id = "results-status";
      el.className = "sr-only";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.getElementById("events").before(el);
    }
    el.textContent =
      count === 1 ? "one gathering shown" : `${count} gatherings shown`;
  }

  function render() {
    const main = document.getElementById("events");
    const mapView = document.getElementById("map-view");

    // chip counts, the day strip and the URL all describe the window we're
    // about to draw, so they're refreshed from the one place that always runs
    syncFilters();
    syncDayTicks();
    syncUrl();

    mapView.hidden = state.view !== "map";
    main.hidden = state.view === "map";
    document.body.classList.toggle("on-map", state.view === "map");
    syncMapToggle();

    if (state.view === "map") {
      renderMap();
      return;
    }
    if (state.view === "tonight") {
      renderTonight(main);
      return;
    }
    renderBrowse(main);
  }

  // True when a wider day window (30 days) would surface more listings than
  // the current filter. Search already spans the full horizon; on "30" there
  // is nothing further to open.
  function canExpandTo30() {
    if (state.day === "30" || state.query.trim()) return false;
    const shown = browseEvents().length;
    const until30 = Date.now() + 30 * 864e5;
    const all30 = state.events.filter(
      (e) => baseFilter(e) && new Date(e.start_at).getTime() <= until30
    ).length;
    return all30 > shown;
  }

  function expandTo30() {
    if (state.day === "30") return;
    state.day = "30";
    state.surprise = null;
    syncDayTicks();
    render();
  }

  function showMoreButton() {
    const wrap = document.createElement("div");
    wrap.className = "show-more";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "key show-more-btn";
    btn.textContent = "show more";
    btn.title = "show the next 30 days";
    btn.addEventListener("click", expandTo30);
    wrap.appendChild(btn);
    return wrap;
  }

  // On the 30-day window, the way on: everything after it. Until the later
  // events are fetched we can't know there are any, so the button shows;
  // once they are, only if something past day 30 passes the filters.
  function canGoFurther() {
    if (state.day !== "30" || state.query.trim()) return false;
    if (!laterLoaded) return true;
    const until30 = Date.now() + 30 * 864e5;
    return state.events.some(
      (e) => baseFilter(e) && new Date(e.start_at).getTime() > until30
    );
  }

  function furtherButton() {
    const wrap = document.createElement("div");
    wrap.className = "show-more";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "key show-more-btn";
    btn.textContent = "further ahead";
    btn.title = "show everything listed after the next 30 days";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "looking further…";
      try {
        await ensureLater();
      } catch (_) {
        btn.disabled = false;
        btn.textContent = "couldn't load — try again";
        return;
      }
      state.day = "all";
      state.surprise = null;
      // the 30 days already drawn stay where they are, so the new ones
      // simply arrive below the button's spot
      renderWithoutCardAnim();
    });
    wrap.appendChild(btn);
    return wrap;
  }

  function renderBrowse(container) {
    const events = browseEvents();
    announceResults(events.length);
    const frag = document.createDocumentFragment();
    const intro = renderLandingIntro();
    if (intro) frag.appendChild(intro);

    if (!events.length) {
      if (canExpandTo30()) {
        const empty = document.createElement("p");
        empty.className = "status";
        empty.textContent =
          "nothing in this window — try a wider look.";
        frag.appendChild(empty);
        frag.appendChild(showMoreButton());
        container.replaceChildren(frag);
        return;
      }
      if (canGoFurther()) {
        const empty = document.createElement("p");
        empty.className = "status";
        empty.textContent = "nothing in the next 30 days — look further ahead?";
        frag.appendChild(empty);
        frag.appendChild(furtherButton());
        container.replaceChildren(frag);
        return;
      }
      const empty = document.createElement("p");
      empty.className = "status";
      empty.textContent = "nothing here — the city is resting.";
      frag.appendChild(empty);
      // always leave a way out: on the 30-day window the only move left
      // is clearing the filters, so offer that instead of dead advice
      const wrap = document.createElement("div");
      wrap.className = "show-more";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "key show-more-btn";
      btn.textContent = "reset filters";
      btn.addEventListener("click", resetFilters);
      wrap.appendChild(btn);
      frag.appendChild(wrap);
      container.replaceChildren(frag);
      return;
    }

    const byDay = new Map();
    const thisYear = londonDate(new Date()).slice(0, 4);
    for (const e of events) {
      const day = new Date(e.start_at).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        // a listing next year says so: "Saturday 9 January 2027"
        ...(londonDate(e.start_at).slice(0, 4) !== thisYear
          ? { year: "numeric" }
          : {}),
        timeZone: "Europe/London",
      }).replace(",", ""); // en-GB puts a comma before a year
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(e);
    }

    for (const [day, dayEvents] of byDay) {
      const section = document.createElement("section");
      section.className = "day-group";

      const h2 = document.createElement("h2");
      h2.className = "day-heading";

      const relative = relativeLabel(dayEvents[0].start_at);
      if (relative) {
        const when = document.createElement("span");
        when.className = "when";
        when.textContent = relative;
        h2.appendChild(when);
      }
      const name = document.createElement("span");
      // relative already says which day it is ("today —"/"tomorrow —"),
      // so drop the weekday here — "Friday 17 July" was long enough to
      // wrap the heading onto two lines on mobile.
      name.textContent = relative
        ? new Date(dayEvents[0].start_at).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            timeZone: "Europe/London",
          })
        : day;
      h2.appendChild(name);

      section.appendChild(h2);

      const grid = document.createElement("div");
      grid.className = "grid";
      dayEvents.forEach((e, i) => grid.appendChild(card(e, i)));
      section.appendChild(grid);
      frag.appendChild(section);
    }
    if (canExpandTo30()) frag.appendChild(showMoreButton());
    else if (canGoFurther()) frag.appendChild(furtherButton());
    container.replaceChildren(frag);
    rebindClickTracking();
  }

  function renderTonight(container) {
    const events = tonightEvents();
    announceResults(events.length);

    const frag = document.createDocumentFragment();
    const head = document.createElement("div");
    head.className = "tonight-head";
    const h2 = document.createElement("h2");
    h2.className = "tonight-title";
    h2.textContent = "tonight";
    const sub = document.createElement("p");
    sub.className = "tonight-sub";
    sub.textContent = events.length
      ? `${events.length} gathering${events.length === 1 ? "" : "s"} still to come in london`
      : "";
    const dice = document.createElement("button");
    dice.className = "key surprise";
    dice.textContent = "surprise me";
    dice.addEventListener("click", () => {
      const pool = events.length ? events : weekPool();
      if (!pool.length) return;
      let pick = pool[Math.floor(Math.random() * pool.length)];
      if (pool.length > 1 && state.surprise && pick === state.surprise) {
        pick = pool[(pool.indexOf(pick) + 1) % pool.length];
      }
      state.surprise = pick;
      render();
    });
    head.append(h2, sub, dice);
    frag.appendChild(head);

    if (state.surprise) {
      const note = document.createElement("p");
      note.className = "status surprise-note";
      note.textContent = "the dice say —";
      frag.appendChild(note);
      const grid = document.createElement("div");
      grid.className = "grid grid-solo";
      grid.appendChild(card(state.surprise, 0));
      frag.appendChild(grid);
      const back = document.createElement("button");
      back.className = "key show-all";
      back.textContent = "show everything tonight";
      back.addEventListener("click", () => {
        state.surprise = null;
        render();
      });
      frag.appendChild(back);
      container.replaceChildren(frag);
      rebindClickTracking();
      return;
    }

    if (!events.length) {
      const empty = document.createElement("p");
      empty.className = "status";
      empty.textContent =
        "the city is quiet tonight — try surprise me for the days ahead.";
      frag.appendChild(empty);
      container.replaceChildren(frag);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "grid";
    events.forEach((e, i) => grid.appendChild(card(e, i)));
    frag.appendChild(grid);
    container.replaceChildren(frag);
    rebindClickTracking();
  }

  function weekPool() {
    const until = Date.now() + 7 * 864e5;
    return state.events.filter(
      (e) => baseFilter(e) && new Date(e.start_at).getTime() <= until
    );
  }

  function relativeLabel(startAt) {
    const fmt = (d) =>
      d.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
    const eventDay = fmt(new Date(startAt));
    const now = new Date();
    if (eventDay === fmt(now)) return "today —";
    if (eventDay === fmt(new Date(now.getTime() + 864e5))) return "tomorrow —";
    return "";
  }

  // ---------- map ----------

  // Single-view sites (no tab bar) reach the map from the filters' where
  // row. It gets a history entry (#on-map) so a phone's back button
  // returns to the list instead of leaving the site, and a bar of its
  // own to get back with, since there are no tabs.
  const MAP_HASH = "#on-map";
  let mapPushed = false;

  function openMap() {
    if (FEATURES.map === false) return;
    if (location.hash !== MAP_HASH) {
      history.pushState(null, "", location.pathname + location.search + MAP_HASH);
      mapPushed = true;
    }
    showMapBar();
    setView("map");
  }

  function closeMap() {
    if (mapPushed) {
      history.back(); // popstate brings the list back
      return;
    }
    // arrived on #on-map directly — step off it without leaving the site
    history.replaceState(null, "", location.pathname + location.search);
    setView("browse");
  }

  function syncMapFromHash() {
    const onMap = location.hash === MAP_HASH && FEATURES.map !== false;
    if (!onMap) mapPushed = false;
    if (onMap === (state.view === "map")) return;
    if (onMap) showMapBar();
    setView(onMap ? "map" : "browse");
  }

  // header pin (sites that carry one): opens the map, or back to the list
  function syncMapToggle() {
    const btn = document.getElementById("map-toggle");
    if (!btn) return;
    const onMap = state.view === "map";
    btn.setAttribute("aria-pressed", String(onMap));
    btn.setAttribute(
      "aria-label",
      onMap ? "Back to the list" : "Show events on a map"
    );
  }

  function showMapBar() {
    if (FEATURES.views !== false || document.getElementById("map-bar")) return;
    const bar = document.createElement("div");
    bar.className = "map-bar";
    bar.id = "map-bar";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "key";
    back.textContent = "← back to the list";
    back.addEventListener("click", closeMap);
    const note = document.createElement("span");
    note.className = "map-note";
    note.id = "map-note";
    bar.append(back, note);
    document.getElementById("map-view").prepend(bar);
  }

  function renderMap() {
    if (state.mapLoaded) {
      drawMarkers();
      return;
    }
    state.mapLoaded = true;
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = () => {
      state.map = L.map("map", { scrollWheelZoom: true }).setView(
        [51.5072, -0.1276],
        11
      );
      const cartoKey = window.LONDO_CONFIG.CARTO_API_KEY || "";
      L.tileLayer(
        `https://{s}.basemaps.cartocdn.com/rastertiles/${SITE.mapTiles || "dark_all"}/{z}/{x}/{y}{r}.png` +
          (cartoKey ? `?key=${encodeURIComponent(cartoKey)}` : ""),
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, &copy; <a href="https://carto.com/attributions">CARTO</a>',
          subdomains: "abcd",
          maxZoom: 19,
        }
      ).addTo(state.map);
      state.markerLayer = L.layerGroup().addTo(state.map);
      const legend = L.control({ position: "bottomleft" });
      legend.onAdd = () => {
        const el = L.DomUtil.create("div", "map-legend");
        el.id = "map-legend";
        L.DomEvent.disableClickPropagation(el);
        // a key row shows just that kind of event; pressing it again
        // brings the rest back
        el.addEventListener("click", (ev) => {
          const row = ev.target.closest("button[data-pin]");
          if (!row) return;
          state.mapPin = state.mapPin === row.dataset.pin ? null : row.dataset.pin;
          drawMarkers();
        });
        return el;
      };
      legend.addTo(state.map);
      drawMarkers();
    };
    script.onerror = () => {
      document.getElementById("map").innerHTML =
        '<p class="status">the map wouldn\'t load — try again later.</p>';
    };
    document.head.appendChild(script);
  }

  function drawMarkers() {
    if (!state.map || !state.markerLayer) return;
    state.markerLayer.clearLayers();
    const note = document.getElementById("map-note");
    if (note) {
      const pinned = mapEvents().length;
      const all = browseEvents().length;
      note.textContent =
        pinned === all
          ? `${all} on the map`
          : `${pinned} of ${all} have a location to pin`;
    }
    drawLegend();
    for (const e of mapEvents()) {
      if (state.mapPin && pinKind(e) !== state.mapPin) continue;
      const color = (CATEGORIES[e.category] || { color: OTHER_PIN }).color;
      const marker = L.circleMarker([e.latitude, e.longitude], {
        radius: 7,
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.65,
      });
      const when = new Date(e.start_at).toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "Europe/London",
      });
      marker.bindPopup(
        `<strong>${escapeHtml(e.title)}</strong><br>` +
          `${when} · ${escapeHtml(formatTime(e))}<br>` +
          `${escapeHtml(e.venue_name || e.address || "")}<br>` +
          (eventPage(e)
            ? `<a href="${escapeHtml(eventHref(e))}">details →</a>`
            : `<a href="${escapeHtml(eventHref(e))}" target="_blank" rel="noopener">open ↗</a>`)
      );
      state.markerLayer.addLayer(marker);
    }
    // Leaflet mis-sizes when initialized while hidden
    setTimeout(() => state.map.invalidateSize(), 60);
  }

  // the key: a swatch per kind of event the pins actually show, so the
  // dots' colours mean something without having to open one
  const OTHER_PIN = "#8e7aa8";

  function pinKind(e) {
    return CATEGORIES[e.category] ? e.category : "other";
  }

  function drawLegend() {
    const el = document.getElementById("map-legend");
    if (!el) return;
    const counts = new Map();
    for (const e of mapEvents()) {
      const key = pinKind(e);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    // the picked kind keeps its row even at 0, so it can be unpicked
    const rows = [...Object.keys(CATEGORIES), "other"]
      .filter((key) => counts.has(key) || key === state.mapPin)
      .map((key) => {
        const cat = CATEGORIES[key] || { label: "other", color: OTHER_PIN };
        const off = state.mapPin && state.mapPin !== key;
        return (
          `<li><button type="button" data-pin="${key}" aria-pressed="${state.mapPin === key}"` +
          `${off ? ' class="off"' : ""}>` +
          `<span class="map-swatch" style="background:${cat.color}"></span>` +
          `${escapeHtml(cat.label)}<span class="map-legend-count">${counts.get(key) || 0}</span></button></li>`
        );
      });
    el.hidden = rows.length === 0;
    el.innerHTML = `<ul>${rows.join("")}</ul>`;
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  }

  // ---------- cards ----------

  function card(e, index) {
    const a = document.createElement("a");
    a.className = "card" + (skipCardAnim ? " instant" : "");
    linkEvent(a, e, "");
    if (!skipCardAnim)
      a.style.animationDelay = `${Math.min(index * 45, 360)}ms`;

    const banner = document.createElement("div");
    banner.className = "banner";
    if (e.image_url) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      // 600 ≈ 2× the 265px min column, so it stays crisp on retina
      setThumb(img, e.image_url, 600, () => {
        img.remove();
        paintPlaceholder(banner, e);
      });
      banner.appendChild(img);
    } else {
      paintPlaceholder(banner, e);
    }

    if (e.category && CATEGORIES[e.category]) {
      const cat = document.createElement("span");
      cat.className = `badge badge-cat badge-cat-${e.category}`;
      cat.textContent = CATEGORIES[e.category].label;
      banner.appendChild(cat);
    }

    if ((e.quality_score ?? 0) >= PICK_THRESHOLD) {
      const pick = document.createElement("span");
      pick.className = "pick-mark";
      pick.textContent = "✦ pick";
      pick.title = "one of the richer listings this week";
      banner.appendChild(pick);
    }

    const body = document.createElement("div");
    body.className = "card-body";

    const time = document.createElement("p");
    time.className = "time";
    const dot = document.createElement("span");
    dot.className = `dot ${timeOfDayClass(e)}`;
    time.appendChild(dot);
    time.appendChild(document.createTextNode(formatTime(e)));
    body.appendChild(time);

    const title = document.createElement("h3");
    title.textContent = e.title;
    body.appendChild(title);

    if (e.hook) {
      const hook = document.createElement("p");
      hook.className = "hook";
      hook.textContent = e.hook;
      body.appendChild(hook);
    }

    if (e.venue_name || e.address) {
      const venue = document.createElement("p");
      venue.className = "venue";
      venue.textContent = e.venue_name || e.address;
      body.appendChild(venue);
    }

    const meta = document.createElement("p");
    meta.className = "meta";
    if (e.is_free) {
      const free = document.createElement("span");
      free.className = "free-tag";
      free.textContent = "free";
      meta.appendChild(free);
    } else if (e.price_min != null) {
      meta.appendChild(
        document.createTextNode(
          e.price_min === e.price_max || e.price_max == null
            ? pounds(e.price_min)
            : `${pounds(e.price_min)}–${pounds(e.price_max)}`
        )
      );
    }
    if (e.organizer_name) {
      if (meta.childNodes.length)
        meta.appendChild(document.createTextNode(" · "));
      meta.appendChild(document.createTextNode(e.organizer_name));
    }
    if (e.area) {
      if (meta.childNodes.length)
        meta.appendChild(document.createTextNode(" · "));
      meta.appendChild(document.createTextNode(e.area));
    }
    if (meta.childNodes.length) body.appendChild(meta);

    if (!e.hook && e.description) {
      const blurb = document.createElement("p");
      blurb.className = "blurb";
      blurb.textContent = e.description.replace(/\s+/g, " ").slice(0, 220);
      body.appendChild(blurb);
    }

    body.appendChild(newTabCue(e));
    a.append(banner, body);
    return a;
  }

  // target="_blank" gives sighted users a visual context switch; screen
  // readers need it said out loud
  function newTabCue(e) {
    const cue = document.createElement("span");
    cue.className = "sr-only";
    cue.textContent = e.source_url
      ? "(opens the ticket page in a new tab)"
      : "(opens the event page in a new tab)";
    return cue;
  }

  function timeOfDayClass(e) {
    const hour = londonHour(e.start_at);
    if (hour < 12) return "dot-morning";
    if (hour < 17) return "dot-afternoon";
    return "dot-evening";
  }

  function paintPlaceholder(banner, e) {
    let c1, c2;
    if (e.category && CATEGORIES[e.category]) {
      ({ color: c1, colorB: c2 } = CATEGORIES[e.category]);
    } else {
      [c1, c2] = GRADIENTS[hash(e.title || "?") % GRADIENTS.length];
    }
    banner.style.background = `linear-gradient(135deg, ${c1}, ${c2})`;
    const span = document.createElement("span");
    span.className = "placeholder-initial";
    span.textContent = (e.title || "?").trim();
    banner.appendChild(span);
  }

  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  function formatTime(e) {
    if (e.is_all_day) return "All day";
    const opts = {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Europe/London",
    };
    const start = new Date(e.start_at).toLocaleTimeString("en-GB", opts);
    if (!e.end_at) return start;
    const end = new Date(e.end_at).toLocaleTimeString("en-GB", opts);
    return `${start} – ${end}`;
  }

  // ---------- spotlight: our next event + this week's picks ----------
  //
  // One row on desktop, SITE.curated.maxTotal columns wide: "Our next
  // event" heads column 1 (if a featured event is live) and "Our top picks
  // this week" heads the rest (maxTotal - 1 picks alongside a featured
  // event, or all maxTotal if there's no featured event). maxTotal is the
  // column count, so it has to match `.spotlight-grid`'s
  // grid-template-columns in sites/psyconnect/theme.css. Mobile turns the
  // picks into a horizontal swipe strip, which is not column-bound, so it
  // can show more of them — SITE.curated.maxMobile, defaulting to maxTotal.

  // Selects up to `limit` events from SITE.curated.organizers/titleMatches,
  // dropping SITE.curated.exclude title matches (e.g. Numinity's weekly
  // running club). Spreads picks across distinct organisers (round-robin,
  // earliest event each, in date order) rather than stacking repeats of
  // one — an organiser only gets a 2nd/3rd pick once every other organiser
  // in the window has already had a turn (see the backfill below).
  function pickCurated(excludeSourceUrl, limit) {
    const cfg = SITE.curated;
    if (!cfg) return [];
    const maxTotal = limit != null ? limit : cfg.maxTotal || 3;
    if (maxTotal <= 0) return [];
    const now = Date.now();
    const excludeTerms = (cfg.exclude || []).map((t) => t.toLowerCase());
    // today's events head the list straight below the strip, so a pick
    // from today only repeats the first cards; picks look further ahead
    const today = londonDate(now);
    // (alwaysPick events are exempt: the site wants them seen even on the day)
    const eligible = (e, days, allowToday) => {
      if (excludeSourceUrl && e.source_url === excludeSourceUrl) return false;
      const t = new Date(e.start_at).getTime();
      if (!(t > now && t <= now + days * 86400000)) return false;
      if (!allowToday && londonDate(e.start_at) === today) return false;
      const title = (e.title || "").toLowerCase();
      return !excludeTerms.some((term) => title.includes(term));
    };
    // state.events is start_at-ascending, so candidates stay in date order.
    const within = (days) =>
      state.events.filter((e) => isCurated(e) && eligible(e, days));

    // The near week is the preference, not the rule: a quiet week from the
    // trusted organisers would otherwise leave the row half empty, so when
    // it can't fill the slots (even with repeats — see the backfill below)
    // we reach further out, stage by stage (windowStages, e.g. 7/14/30 days).
    // Sorting is by date throughout, so the near events still come first.
    // Widening is decided against the larger of maxTotal/maxMobile, never
    // against the caller's own limit: renderSpotlight re-runs this with a
    // smaller limit just to get the desktop-sized subset's organiser spread
    // (see below), and that recompute has to widen to the *same* window the
    // full (mobile) pick list did — otherwise the two calls can land on
    // different-sized candidate pools with different organiser round-robins,
    // and the "desktop" picks stop being a subset of the "mobile" ones, so
    // renderSpotlight's desktopSet.has(e) check silently drops picks that
    // never even appear in the mobile list to compare against.
    const stages = cfg.windowStages && cfg.windowStages.length
      ? cfg.windowStages
      : [cfg.windowDays || 7];
    const widenThreshold = Math.max(cfg.maxTotal || 3, cfg.maxMobile || 0);
    let candidates = [];
    for (const days of stages) {
      candidates = within(days);
      if (candidates.length >= widenThreshold) break;
    }

    // SITE.curated.alwaysPick: a kind of event the site wants seen
    // whenever one is on (Bohm dialogues), found anywhere in the widest
    // window by title or description. They take the first slots, ahead of
    // the date-ordered round-robin below, which fills whatever's left.
    // alwaysPickMax caps how many of them the row holds in all, so the
    // round-robin doesn't add more of the same kind on top.
    const alwaysTerms = (cfg.alwaysPick || []).map((t) => t.toLowerCase());
    const isAlways = (e) => {
      const text = `${e.title || ""} ${e.description || ""}`.toLowerCase();
      return alwaysTerms.some((term) => text.includes(term));
    };
    const pinned = alwaysTerms.length
      ? state.events
          .filter((e) => eligible(e, stages[stages.length - 1], true) && isAlways(e))
          .slice(0, Math.min(maxTotal, cfg.alwaysPickMax || maxTotal))
      : [];
    if (alwaysTerms.length) candidates = candidates.filter((e) => !isAlways(e));
    if (!candidates.length && !pinned.length) return [];

    const orgKey = (e) => (e.organizer_name || "").toLowerCase();
    const byOrg = new Map();
    for (const e of candidates) {
      if (!byOrg.has(orgKey(e))) byOrg.set(orgKey(e), []);
      byOrg.get(orgKey(e)).push(e);
    }
    // organisers in date-of-earliest-event order — whichever organiser has
    // the soonest event gets first look-in, so a prolific organiser doesn't
    // lose its most timely pick just for being prolific
    const orgOrder = [...byOrg.keys()].sort(
      (a, b) =>
        new Date(byOrg.get(a)[0].start_at) - new Date(byOrg.get(b)[0].start_at)
    );

    const picks = [...pinned];
    const used = new Set(pinned);
    for (const org of orgOrder) {
      if (picks.length >= maxTotal) break;
      const e = byOrg.get(org)[0];
      picks.push(e);
      used.add(e);
    }
    // still short (fewer distinct organisers than maxTotal) — backfill
    // from remaining candidates, in date order, repeats allowed
    for (const e of candidates) {
      if (picks.length >= maxTotal) break;
      if (used.has(e)) continue;
      picks.push(e);
      used.add(e);
    }

    return picks.sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
  }

  // kind: "featured" (our own event) or "pick" (curated third party) —
  // only used for the card's border colour now; the group heading carries
  // the "what is this" label.
  function spotlightCard(e, kind, index) {
    const card = document.createElement("a");
    card.className =
      "spotlight-card spotlight-" + kind + (skipCardAnim ? " instant" : "");
    // same staggered settle as the browse cards (see card())
    if (!skipCardAnim)
      card.style.animationDelay = `${Math.min(index * 45, 360)}ms`;
    linkEvent(card, e, kind + "/");

    if (e.image_url) {
      const media = document.createElement("div");
      media.className = "spotlight-media";
      const img = document.createElement("img");
      img.alt = "";
      // the first cards are the page's largest paint (LCP) on first load;
      // past them, a phone's strip is off-screen until swiped
      if (index < 2) img.fetchPriority = "high";
      else img.loading = "lazy";
      setThumb(img, e.image_url, 700, () => media.remove(), SPOTLIGHT_SIZES);
      media.appendChild(img);
      card.appendChild(media);
    }

    const body = document.createElement("div");
    body.className = "spotlight-body";

    if (kind === "pick" && e.organizer_name) {
      const eyebrow = document.createElement("p");
      eyebrow.className = "spotlight-eyebrow";
      eyebrow.textContent = e.organizer_name;
      body.appendChild(eyebrow);
    }

    const title = document.createElement("h3");
    title.textContent = e.title;
    body.appendChild(title);

    const when = document.createElement("p");
    when.className = "spotlight-when";
    const day = new Date(e.start_at).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Europe/London",
    });
    when.append([day, formatTime(e)].filter(Boolean).join(" · "));
    // venue is its own span so mobile can drop it (see .spotlight-venue)
    if (e.venue_name) {
      const venue = document.createElement("span");
      venue.className = "spotlight-venue";
      venue.textContent = " · " + e.venue_name;
      when.appendChild(venue);
    }
    body.appendChild(when);

    const blurb = (e.hook || e.description || "").trim();
    if (blurb) {
      const p = document.createElement("p");
      p.className = "spotlight-blurb";
      p.textContent =
        blurb.length > 200 ? blurb.slice(0, 197).trimEnd() + "…" : blurb;
      body.appendChild(p);
    }

    body.appendChild(newTabCue(e));
    card.appendChild(body);
    return card;
  }

  // Day-heading-styled <h2> placed at a given grid column span, so it
  // heads exactly the columns its cards occupy below it. `accentPhrase`
  // (from SITE.featured.accent/SITE.curated.accent) gets the same accent
  // colour as a day-heading's "today —" (class "when" reuses that rule);
  // the rest of the label stays plain ink.
  function spotlightHeading(label, accentPhrase, className, colStart, colEnd) {
    const h2 = document.createElement("h2");
    h2.className = "day-heading spotlight-heading " + className;
    h2.style.gridColumn = colStart + " / " + colEnd;

    const idx = accentPhrase ? label.indexOf(accentPhrase) : -1;
    if (idx === -1) {
      h2.textContent = label;
      return h2;
    }
    const before = label.slice(0, idx);
    const after = label.slice(idx + accentPhrase.length);
    if (before) h2.appendChild(document.createTextNode(before));
    const when = document.createElement("span");
    when.className = "when";
    when.textContent = accentPhrase;
    h2.appendChild(when);
    if (after) h2.appendChild(document.createTextNode(after));

    return h2;
  }

  // Dismissing the spotlight is a rest for the week, not a setting: the
  // picks turn over, so it comes back with a new set rather than being
  // gone for good.
  const SPOTLIGHT_KEY = "spotlight-dismissed";
  const SPOTLIGHT_REDISPLAY_MS = 7 * 24 * 60 * 60 * 1000;

  function spotlightDismissed() {
    try {
      const t = Number(localStorage.getItem(storeKey(SPOTLIGHT_KEY)));
      return t && Date.now() - t < SPOTLIGHT_REDISPLAY_MS;
    } catch (_) {
      return false; // private windows and blocked storage just keep it
    }
  }

  // Which cards the row holds — mirror of spotlight_key() in build_site.py,
  // which stamps it on a row built into the page (psyconnect), so a static
  // row the live data agrees with is kept rather than rebuilt: rebuilding
  // would restart its images and push the page's largest paint back.
  function spotlightKey(featured, picks) {
    const keys = picks.map((e) => e.dedupe_key || "");
    if (featured) keys.unshift("featured:" + (featured.dedupe_key || ""));
    return keys.join("|");
  }

  function renderSpotlight() {
    const section = document.getElementById("spotlight");
    if (spotlightDismissed()) {
      section.hidden = true;
      return;
    }
    // state.events is start_at-sorted, so the first match is the next one
    const featured =
      SITE.featured &&
      state.events.find(
        (ev) => isOurs(ev) && new Date(ev.start_at).getTime() > Date.now()
      );
    // Desktop is column-bound: the row is maxTotal columns wide and the
    // featured card takes the first one, so picks get whatever's left. The
    // mobile strip just scrolls, so it can carry more (maxMobile, default
    // maxTotal). Fetch the larger of the two; picks past the desktop set are
    // marked strip-only and hidden by CSS above 640px.
    const curated = SITE.curated || {};
    const maxTotal = curated.maxTotal || 3;
    const desktopLimit = featured ? maxTotal - 1 : maxTotal;
    const pickLimit = SITE.curated
      ? Math.max(maxTotal, curated.maxMobile || 0)
      : 0;
    const picks = pickLimit
      ? pickCurated(featured && featured.source_url, pickLimit)
      : [];

    if (!featured && !picks.length) {
      section.hidden = true;
      return;
    }

    const key = spotlightKey(featured, picks);
    if (section.dataset.key === key && section.querySelector(".spotlight-grid")) {
      bindSpotlightClose(section);
      section.hidden = false;
      rebindClickTracking();
      return;
    }

    const grid = document.createElement("div");
    grid.className = "spotlight-grid";
    section.classList.toggle("no-featured", !featured);

    const pickStart = featured ? 2 : 1;
    // Heading spans only the desktop-visible picks (featured caps the row at
    // 2) so the extra 3rd pick can't force an implicit 4th grid column.
    const desktopPicks = Math.min(picks.length, desktopLimit);
    const pickEnd = pickStart + Math.max(desktopPicks, featured ? 0 : 1);

    if (featured) {
      grid.appendChild(
        spotlightHeading(
          SITE.featured.label || "Our next event",
          SITE.featured.accent || "next event",
          "spotlight-heading-featured",
          1,
          2
        )
      );
    }
    if (picks.length) {
      grid.appendChild(
        spotlightHeading(
          (SITE.curated && SITE.curated.label) || "Our top picks this week",
          (SITE.curated && SITE.curated.accent) || "top picks",
          "spotlight-heading-picks",
          pickStart,
          pickEnd
        )
      );
    }

    if (featured) {
      const card = spotlightCard(featured, "featured", 0);
      card.style.gridColumn = "1";
      grid.appendChild(card);
    }
    // Picks live in their own wrapper so mobile can turn them into a
    // horizontal swipe strip; on desktop the wrapper is display:contents, so
    // the cards rejoin the grid and their inline grid-column places them.
    if (picks.length) {
      const picksWrap = document.createElement("div");
      picksWrap.className = "spotlight-picks";
      // Desktop keeps the picks it would have chosen on its own; pickCurated
      // spreads across organisers, so the desktop set is the limit-N
      // selection, not "the first N by date". Everything else is strip-only:
      // display:none on desktop, so its column never matters.
      const desktopSet =
        picks.length > desktopLimit
          ? new Set(
              pickCurated(featured && featured.source_url, desktopLimit)
            )
          : new Set(picks);
      let col = pickStart;
      picks.forEach((e, i) => {
        const card = spotlightCard(e, "pick", featured ? i + 1 : i);
        if (desktopSet.has(e)) {
          card.style.gridColumn = String(col++);
        } else {
          card.classList.add("spotlight-pick-extra");
        }
        picksWrap.appendChild(card);
      });
      grid.appendChild(picksWrap);
    }

    const close = document.createElement("button");
    close.className = "spotlight-close";
    close.type = "button";
    close.setAttribute("aria-label", "hide the picks");
    close.title = "hide the picks";
    close.innerHTML = "&times;";

    section.replaceChildren(close, grid);
    section.dataset.key = key;
    bindSpotlightClose(section);
    section.hidden = false;
    rebindClickTracking();
  }

  // onclick, not addEventListener: a kept row is re-adopted on every render
  function bindSpotlightClose(section) {
    section.querySelector(".spotlight-close").onclick = () => {
      try {
        localStorage.setItem(storeKey(SPOTLIGHT_KEY), String(Date.now()));
      } catch (_) {
        /* it still hides for this visit */
      }
      section.hidden = true;
    };
  }

  // ---------- analytics (GoatCounter: open source, cookieless) ----------

  function initAnalytics() {
    const endpoint = window.LONDO_CONFIG.GOATCOUNTER;
    if (!endpoint) return;
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://gc.zgo.at/count.js";
    s.dataset.goatcounter = endpoint;
    document.head.appendChild(s);
  }

  // count tab switches as virtual pageviews (/tonight, /map)
  function countView(view) {
    if (window.goatcounter && window.goatcounter.count) {
      window.goatcounter.count({
        path: "/" + view,
        title: (SITE.displayName || SITE.name || "londo") + " — " + view,
        event: false,
      });
    }
  }

  // ---------- theming ----------

  function applyTimeTheme() {
    const hour = new Date().getHours();
    const theme =
      hour >= 5 && hour < 11
        ? "dawn"
        : hour >= 11 && hour < 17
          ? "day"
          : hour >= 17 && hour < 22
            ? "dusk"
            : "night";
    document.body.classList.add(`theme-${theme}`);
  }

  // ---------- wiring ----------

  function bindControls() {
    // a short debounce: repainting ~200 cards on every keystroke makes
    // fast typing stutter, and the live region would chatter per letter
    let searchTimer;
    document.getElementById("search").addEventListener("input", (ev) => {
      state.query = ev.target.value;
      state.surprise = null;
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(render, 150);
      // a search reaches past the first load's 30 days: fetch the rest once,
      // then repaint with whatever the box says by then
      if (state.query.trim() && !laterLoaded)
        ensureLater().then(render, () => {});
    });

    // lens toggle: pick a stop directly
    document.getElementById("lens-toggle").addEventListener("click", (ev) => {
      const stop = ev.target.closest(".lens-stop");
      if (!stop || stop.dataset.lens === state.lens) return;
      state.surprise = null;
      setLens(stop.dataset.lens);
      render();
    });

    const mapToggle = document.getElementById("map-toggle");
    if (mapToggle) {
      if (FEATURES.map === false) mapToggle.hidden = true;
      mapToggle.addEventListener("click", () =>
        state.view === "map" ? closeMap() : openMap()
      );
    }

    // view keys live in the header (desktop) and bottom bar (mobile)
    for (const navId of ["view-tabs", "bottom-tabs"]) {
      document.getElementById(navId).addEventListener("click", (ev) => {
        const btn = ev.target.closest("button[data-view]");
        if (!btn) return;
        setView(btn.dataset.view);
      });
    }

    document.getElementById("category-pills").addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-category]");
      if (!btn) return;
      clearLanding();
      state.category = btn.dataset.category;
      state.surprise = null;
      document
        .querySelectorAll("#category-pills .key")
        .forEach((p) => p.classList.toggle("lit", p === btn));
      render();
    });

    // area dial: press a zone to select; press the lit zone (or tap the
    // readout) to go back to anywhere
    document.getElementById("compass-unit").addEventListener("click", (ev) => {
      if (ev.target.closest("#area-readout")) {
        if (!state.area) return;
        state.area = null;
      } else {
        const zone = ev.target.closest(".zone");
        if (!zone) return;
        state.area = state.area === zone.dataset.area ? null : zone.dataset.area;
      }
      state.surprise = null;
      syncCompass();
      render();
    });

    // pinned 7/30 day ranges next to the date ticker
    document.getElementById("range-ticks").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".tick");
      if (!btn) return;
      if (state.day === btn.dataset.day) return;
      state.day = btn.dataset.day;
      state.surprise = null;
      renderWithoutCardAnim();
      scrollToEvents();
    });

    enableDragScroll(document.getElementById("week-strip"));
    // psyconnect's practice rail is a tape too; its pills are redrawn
    // inside it, so the listeners on the rail itself survive
    const rail = document.getElementById("practice-rail");
    if (rail) enableDragScroll(rail);

    window.addEventListener("popstate", syncMapFromHash);

    document
      .getElementById("filters-toggle")
      .addEventListener("click", () => toggleFilters());

    document
      .getElementById("filters-close")
      .addEventListener("click", () => toggleFilters(false));

    document.getElementById("filters-expand").addEventListener("click", () => {
      expandTo30();
      scrollToEvents();
    });

    document.getElementById("free-toggle").addEventListener("change", (ev) => {
      state.freeOnly = ev.target.checked;
      state.surprise = null;
      render();
    });

    document
      .getElementById("reset-filters")
      .addEventListener("click", resetFilters);
  }

  const LOADING_LINES = [
    "gathering events…",
    "consulting the city…",
    "finding the good stuff…",
    "asking around…",
    "scanning noticeboards…",
    "following the chalk arrows…",
    "checking what's on…",
    "listening for drums…",
    "something's happening tonight…",
    "the city never really sleeps…",
    "hold tight…",
  ];

  function startLoadingCycle() {
    const el = document.getElementById("loading-msg");
    if (!el) return;
    let i = 0;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    return setInterval(() => {
      i = (i + 1) % LOADING_LINES.length;
      if (reduceMotion) {
        el.textContent = LOADING_LINES[i];
        return;
      }
      el.classList.add("is-fading");
      window.setTimeout(() => {
        el.textContent = LOADING_LINES[i];
        el.classList.remove("is-fading");
      }, 280);
    }, 2200);
  }

  // Footer topic links → the static /t/<slug>/ pages, so the homepage's
  // only internal links point at the canonical crawl surface instead of
  // minting ?topic= near-duplicates of / for every topic. file:// previews
  // can't serve directory indexes, so they keep the SPA landing links.
  function renderSeoNav() {
    const nav = document.getElementById("seo-nav");
    if (!nav) return;
    const staticPages = location.protocol !== "file:";
    const frag = document.createDocumentFragment();
    let first = true;
    for (const topic of TOPICS) {
      const slug = TOPIC_SLUGS[topic];
      if (!slug) continue;
      if (!first) {
        const sep = document.createElement("span");
        sep.className = "seo-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "·";
        frag.appendChild(sep);
      }
      first = false;
      const a = document.createElement("a");
      a.href = staticPages
        ? `t/${encodeURIComponent(slug)}/`
        : `?topic=${encodeURIComponent(slug)}`;
      a.textContent = topic;
      frag.appendChild(a);
    }
    // the practice pages, after the topics — same set the static pages
    // carry in their own footer
    for (const spec of PRACTICES) {
      const sep = document.createElement("span");
      sep.className = "seo-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      frag.appendChild(sep);
      const a = document.createElement("a");
      a.href = staticPages
        ? `p/${encodeURIComponent(spec.slug)}/`
        : `?practice=${encodeURIComponent(spec.slug)}`;
      a.textContent = spec.label;
      frag.appendChild(a);
    }
    // the /o/ index of hosts (build_site.py writes it when this is on)
    if (FEATURES.organizerPages) {
      const sep = document.createElement("span");
      sep.className = "seo-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      frag.appendChild(sep);
      const a = document.createElement("a");
      a.href = staticPages ? "o/" : "o/index.html";
      a.textContent = "hosts";
      frag.appendChild(a);
    }
    // the /articles/ hub (build_site.py writes it when this is on)
    if (FEATURES.articles) {
      const sep = document.createElement("span");
      sep.className = "seo-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      frag.appendChild(sep);
      const a = document.createElement("a");
      a.href = staticPages ? "articles/" : "articles/index.html";
      a.textContent = "articles";
      frag.appendChild(a);
    }
    nav.replaceChildren(frag);
    renderChannelLink();
  }

  // Optional "follow us" line under the topic nav (SITE.channel in
  // config.js) — empty url means the slot stays invisible.
  function renderChannelLink() {
    const channel = SITE.channel || {};
    if (!channel.url) return;
    const nav = document.getElementById("seo-nav");
    if (!nav || document.getElementById("channel-link")) return;
    const p = document.createElement("p");
    p.id = "channel-link";
    const a = document.createElement("a");
    a.href = channel.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = channel.label || "follow us";
    p.appendChild(a);
    nav.after(p);
  }

  // --- Launch splash (installed app only) -------------------------------
  // A full-screen branded launch screen — the loader orb + site logo — shown
  // only when opened standalone (the installed app), so ordinary web visits
  // don't gain an extra splash step. Reuses the existing .loader markup/CSS.
  let splashEl = null;
  let splashShownAt = 0;
  // minimum time the splash stays up before fading, so a fast (cached) load
  // still gets the full branded moment instead of a flash
  const SPLASH_MIN_MS = 1000;
  function showSplash() {
    if (!isStandalone() || document.getElementById("splash")) return;
    splashShownAt = performance.now();
    const el = document.createElement("div");
    el.id = "splash";
    if (SITE.logo) el.classList.add("has-logo");
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      (SITE.logo ? `<img class="splash-logo" src="${SITE.logo}" alt="">` : "") +
      '<div class="loader">' +
      '<span class="loader-ring r1"></span>' +
      '<span class="loader-ring r2"></span>' +
      '<span class="loader-ring r3"></span>' +
      '<span class="loader-core"></span>' +
      '<span class="loader-spark s1"></span>' +
      '<span class="loader-spark s2"></span>' +
      '<span class="loader-spark s3"></span>' +
      '<span class="loader-spark s4"></span>' +
      "</div>";
    document.body.appendChild(el);
    splashEl = el;
  }
  function hideSplash() {
    if (!splashEl) return;
    const el = splashEl;
    splashEl = null;
    const fadeOut = () => {
      if (prefersReducedMotion()) {
        el.remove();
        return;
      }
      el.classList.add("is-hiding"); // simple fade-out (CSS opacity transition)
      el.addEventListener("transitionend", () => el.remove(), { once: true });
      // belt-and-braces: if transitionend never fires, still clean up
      window.setTimeout(() => el.remove(), 700);
    };
    // hold for the minimum linger, then fade — even if the data loaded instantly
    const remaining = SPLASH_MIN_MS - (performance.now() - splashShownAt);
    if (remaining > 0) window.setTimeout(fadeOut, remaining);
    else fadeOut();
  }

  // --- Install hint banner ----------------------------------------------
  // Non-invasive, dismissible nudge. Platform-split: Android/Chromium gets a
  // real one-tap install (beforeinstallprompt); iOS Safari gets the manual
  // "Share -> Add to Home Screen" hint (iOS exposes no install API).
  const INSTALL_HINT_KEY = "install-hint-dismissed";
  const INSTALL_HINT_REDISPLAY_MS = 60 * 24 * 60 * 60 * 1000; // ~60 days
  const INSTALL_HINT_DELAY_MS = 4000;
  let deferredPrompt = null;

  function installHintDismissed() {
    try {
      const t = Number(localStorage.getItem(storeKey(INSTALL_HINT_KEY)));
      return t && Date.now() - t < INSTALL_HINT_REDISPLAY_MS;
    } catch (_) {
      return false;
    }
  }
  function markInstallHintDismissed() {
    try {
      localStorage.setItem(storeKey(INSTALL_HINT_KEY), String(Date.now()));
    } catch (_) {
      /* private mode / storage disabled — just skip persistence */
    }
  }

  // Register listeners early: beforeinstallprompt can fire before the banner's
  // delayed appearance, and appinstalled can arrive from the browser UI.
  function initInstallHint() {
    if (FEATURES.installHint === false || isStandalone()) return;
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
    });
    window.addEventListener("appinstalled", () => {
      markInstallHintDismissed();
      removeInstallHint();
    });
  }

  function removeInstallHint() {
    const el = document.getElementById("install-hint");
    if (!el) return;
    if (prefersReducedMotion()) {
      el.remove();
      return;
    }
    el.classList.remove("is-in");
    el.addEventListener("transitionend", () => el.remove(), { once: true });
    window.setTimeout(() => el.remove(), 500);
  }

  const SHARE_SVG =
    '<svg class="install-hint-share" viewBox="0 0 24 24" aria-hidden="true" ' +
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/>' +
    '<path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';

  // Safari 26 tucks Share into a menu: its toolbar button is three lines,
  // the bottom one shorter
  const MENU_SVG =
    '<svg class="install-hint-share" viewBox="0 0 24 24" aria-hidden="true" ' +
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
    '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h10"/></svg>';

  // the steps to the Share sheet: one tap on older Safari, two on 26+
  function shareSteps() {
    const m = UA.match(/Version\/(\d+)/);
    return m && Number(m[1]) >= 26
      ? `${MENU_SVG} → <b>Share</b>`
      : `Share ${SHARE_SVG}`;
  }

  function renderInstallHint(mode) {
    if (!mode || document.getElementById("install-hint")) return;
    const name = SITE.displayName || SITE.name || "londo";

    const wrap = document.createElement("div");
    wrap.id = "install-hint";
    wrap.className = "install-hint";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", `install ${name}`);

    const icon = document.createElement("div");
    icon.className = "install-hint-icon";
    icon.setAttribute("aria-hidden", "true");
    // square app icon, not the wide wordmark logo (which squashes in a box)
    icon.innerHTML = '<img src="icons/apple-touch-icon.png" alt="">';

    const body = document.createElement("div");
    body.className = "install-hint-body";
    const title = document.createElement("p");
    title.className = "install-hint-title";
    title.textContent = `Install ${name}`;
    const text = document.createElement("p");
    text.className = "install-hint-text";
    if (mode === "ios") {
      text.innerHTML = `Tap ${shareSteps()} → <b>Add to Home Screen</b>.`;
    } else if (mode === "ios-other") {
      // iOS can only install from Safari; other iOS browsers can't (and
      // don't report Safari's version, so these steps are the generic ones)
      text.innerHTML =
        `Open in <b>Safari</b>, then Share ${SHARE_SVG} → <b>Add to Home Screen</b>.`;
    } else {
      text.textContent = "Add it to your home screen for full-screen access.";
    }
    body.append(title, text);

    wrap.append(icon, body);

    if (mode === "android") {
      const install = document.createElement("button");
      install.className = "install-hint-install";
      install.type = "button";
      install.textContent = "Install";
      install.addEventListener("click", async () => {
        if (!deferredPrompt) {
          removeInstallHint();
          return;
        }
        deferredPrompt.prompt();
        try {
          await deferredPrompt.userChoice;
        } catch (_) {
          /* ignore */
        }
        deferredPrompt = null;
        markInstallHintDismissed();
        removeInstallHint();
      });
      wrap.append(install);
    }

    const close = document.createElement("button");
    close.className = "install-hint-close";
    close.type = "button";
    close.setAttribute("aria-label", "dismiss");
    close.innerHTML = "&times;";
    close.addEventListener("click", () => {
      markInstallHintDismissed();
      removeInstallHint();
    });
    wrap.append(close);

    document.body.appendChild(wrap);
    // next frame so the slide-up transition runs
    requestAnimationFrame(() => wrap.classList.add("is-in"));
  }

  // Called after the first successful render: wait a beat (non-invasive),
  // then show the hint if we can actually guide an install on this platform.
  function maybeShowInstallHint() {
    if (FEATURES.installHint === false) return;
    if (isStandalone() || installHintDismissed()) return;
    if (!deferredPrompt && !isIOS()) return;
    window.setTimeout(() => {
      if (isStandalone() || installHintDismissed()) return;
      // Android/Chromium: real one-tap install. iOS Safari: Share -> Add to
      // Home Screen. Other iOS browsers: can't install, so tell them to open
      // in Safari first.
      const mode = deferredPrompt
        ? "android"
        : isIOSSafari()
        ? "ios"
        : isIOS()
        ? "ios-other"
        : null;
      renderInstallHint(mode);
    }, INSTALL_HINT_DELAY_MS);
  }

  async function init() {
    showSplash();
    initInstallHint();
    if ("serviceWorker" in navigator) {
      // registered after load so the first visit's shell precache
      // (addAll in sw.js) doesn't compete with the page's own fonts/images
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("sw.js").catch(() => {});
      });
      // A cache-version bump (sw.js CACHE) installs a new worker that takes
      // over via skipWaiting+clients.claim, but the *already-open* tab keeps
      // running the JS it loaded under the old one until it navigates again
      // — so a deploy fix can sit invisible behind "your last visit" for
      // days on an installed PWA. controllerchange fires when that handover
      // happens, so a single reload picks up the new shell without a manual
      // hard refresh. It ALSO fires on a first-ever visit, when clients.claim
      // takes an uncontrolled page — that page already runs the current JS,
      // and reloading it there cost every new visitor (and PageSpeed) a
      // whole second page load, so only reload a page that already had a
      // worker. `reloaded` guards against a reload loop.
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController || reloaded) return;
        reloaded = true;
        window.location.reload();
      });
    }
    applyTimeTheme();
    initAnalytics();
    renderSeoNav();
    bindControls();
    if (FEATURES.views === false) {
      // single-view site: browse only, no tab bars
      document.getElementById("view-tabs").hidden = true;
      document.getElementById("bottom-tabs").hidden = true;
    } else if (FEATURES.map === false) {
      // keep browse/tonight; hide map entry points only
      document
        .querySelectorAll('.view-key[data-view="map"]')
        .forEach((el) => {
          el.hidden = true;
        });
    }
    renderWeekStrip();
    setLens("all");
    const loadingTimer = startLoadingCycle();
    if (SUPABASE_URL.startsWith("YOUR_")) {
      clearInterval(loadingTimer);
      document.getElementById("events").innerHTML =
        '<p class="status">set SUPABASE_URL and SUPABASE_ANON_KEY in web/config.js</p>';
      return;
    }
    await attemptLoad(loadingTimer);
    // if the first load failed (e.g. iOS PWA woke before the network did),
    // heal automatically when the app next becomes visible or comes online,
    // so the user doesn't have to force-quit and relaunch.
    if (!eventsLoaded) armLoadRetry();
  }

  let eventsLoaded = false;

  // build_site.py puts a plain list of the next 30 days in the shell, for
  // crawlers and AI assistants that don't run JavaScript; an inline script
  // hides it before first paint. The first render replaces it. If the
  // events won't load, it comes back under the error as the fallback.
  const homeListing = document.getElementById("home-listing");
  function showHomeListing(container) {
    if (!homeListing || !container) return;
    homeListing.hidden = false;
    container.appendChild(homeListing);
  }

  // Cards open the listing's page in this tab, so back has to land where
  // you were. A page kept whole in the back/forward cache needs nothing;
  // one that reloads renders its list only after the fetch, by which time
  // the browser has given up restoring — so keep the spot ourselves.
  const SCROLL_KEY = "londo:scroll";
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(
        SCROLL_KEY,
        JSON.stringify({ url: location.href, y: window.scrollY })
      );
    } catch (_) {
      /* private mode: back lands at the top, as before */
    }
  });

  function restoreScroll() {
    try {
      const nav = performance.getEntriesByType("navigation")[0];
      if (!nav || nav.type !== "back_forward") return;
      const saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || "null");
      if (saved && saved.url === location.href && saved.y > 0)
        requestAnimationFrame(() => window.scrollTo(0, saved.y));
    } catch (_) {
      /* nothing saved, or storage refused */
    }
  }

  async function attemptLoad(loadingTimer) {
    try {
      const [events] = await Promise.all([
        fetchEventsWithRetry(),
        loadPractices(),
        loadEventPages(),
      ]);
      state.events = events.filter(siteMatch);
      clearInterval(loadingTimer);
      // the footer ran before practices.json arrived; redraw it with them
      renderSeoNav();
      applyLandingFromUrl();
      applyStateFromUrl();
      if (wantsLater()) {
        // best effort: without them the first 30 days still draw
        try {
          await ensureLater();
        } catch (_) {}
      }
      // sync chrome to any landing filter (topic chips / category / day)
      document
        .querySelectorAll("#category-pills .key")
        .forEach((k) =>
          k.classList.toggle("lit", k.dataset.category === state.category)
        );
      syncDayTicks();
      renderSpotlight();
      maybeShowEnrichedControls();
      renderLastUpdated();
      syncCompass();
      render();
      restoreScroll();
      syncMapFromHash();
      hideSplash();
      maybeShowInstallHint();
      eventsLoaded = true;
    } catch (err) {
      clearInterval(loadingTimer);
      hideSplash();
      const events = document.getElementById("events");
      if (events) {
        events.innerHTML =
          `<p class="status">the window is fogged up — events wouldn't load ` +
          `(${err.message}). ` +
          `<button class="key" id="retry-load" type="button">try again</button></p>`;
        const btn = document.getElementById("retry-load");
        if (btn) btn.addEventListener("click", reloadEvents);
        showHomeListing(events);
      }
    }
  }

  async function reloadEvents() {
    if (eventsLoaded) return;
    const events = document.getElementById("events");
    if (events) {
      events.innerHTML =
        '<p class="status" aria-live="polite">reconnecting…</p>';
      showHomeListing(events);
    }
    await attemptLoad(startLoadingCycle());
  }

  function armLoadRetry() {
    const onWake = () => {
      if (!eventsLoaded && document.visibilityState === "visible") {
        reloadEvents();
      }
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    window.addEventListener("pageshow", onWake);
  }

  init();
})();
