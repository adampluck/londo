/* Weekly-email sign-up modal.

   Built entirely in the browser, after the page has settled: the static
   pages carry nothing but this script tag, so titles, copy, JSON-LD and
   the sitemap are untouched. Loaded only where a site asks for it — the
   static pages get the tag from build_site.py (with the page's kind, name
   and interest tags as data-* attributes); the SPA shell has its own tag.

   When it shows:
   - never on the page a visitor lands on from outside — Google penalises
     pop-ups that cover content straight after a search click. Either they
     navigate within the site, or they stay 45s and scroll halfway.
     Visitors sent by ChatGPT (never Google) need only scroll a little;
   - never again within 30 days of a dismissal, and never after a sign-up;
   - never to visitors arriving from the email itself, then or later: the
     visit is remembered, and the callouts stay away for them too.
   #signup in the URL forces it (for previewing), and anything marked
   data-signup-open (the header's envelope, the footer link) opens it on a
   click, whatever the rules above say.

   Interests are never asked for: the tags come from the page, and the
   worker files the subscriber under them in Kit.

   Experiments (see "experiments" below, and scripts/signup_report.py):
   each visitor is in one arm of each test for good, and every GoatCounter
   event carries the arms as its last path segment. */
(() => {
  const me = document.currentScript;
  const SITE = (window.LONDO_CONFIG && window.LONDO_CONFIG.SITE) || {};
  const conf = SITE.signup || {};
  const d = me ? me.dataset : {};
  const endpoint = d.endpoint || conf.workerUrl || "";
  const sitekey = d.sitekey || conf.turnstileSiteKey || "";
  const forced = location.hash === "#signup";
  const KEY = "pc-signup";
  const SNOOZE_MS = 30 * 864e5;
  const DWELL_MS = 45e3;

  // ---- what this page is about -------------------------------------------
  const params = new URLSearchParams(location.search);
  let kind = d.kind || "home";
  let name = d.name || "";
  let tags = (d.tags || "").split(",").filter(Boolean);
  if (kind === "home" && params.get("topic")) {
    // the SPA's topic landings (?topic=psychedelics)
    kind = "topic";
    name = params.get("topic");
  }
  if (kind === "topic" && !tags.length && name) tags = [topicSlug(name)];

  function topicSlug(t) {
    return String(t).split(/[\s&]/)[0].toLowerCase();
  }

  const TOPIC_TITLES = {
    psychedelics: "Where London’s psychedelic community meets",
    consciousness: "Where London’s consciousness explorers meet",
    spirituality: "London’s ceremonies & rituals, every week",
    connection: "Where London comes to connect",
    healing: "London’s healing gatherings, every week",
  };

  function copy() {
    switch (kind) {
      case "event":
        return ["Liked this? There’s plenty more",
          `Gatherings like ${name || "this one"}, in your inbox every week.`];
      case "practice":
      case "area":
        return [`Your weekly ${name} fix`,
          `London’s ${name} and kindred gatherings, in one weekly email.`];
      case "topic":
        return [TOPIC_TITLES[tags[0]] || "Your week of gatherings, picked for you",
          "Talks, circles and gatherings, picked for you every week."];
      case "organizer":
        return [`More nights like ${name}’s`,
          "Kindred hosts and gatherings across London, every week."];
      case "venue":
        return [`More nights like ${name}`,
          "London’s best-kept gatherings, picked for you every week."];
      case "tonight":
        return ["Don’t find out on the night",
          "Get the week ahead in your inbox, picked for you."];
      default:
        return ["Find your people, every week",
          "London’s ceremonies, circles and dance floors, picked for you."];
    }
  }

  // The callout's copy: calmer than the modal's, since it's found at the
  // foot of the page rather than put in front of anyone
  function calloutCopy() {
    switch (kind) {
      case "event":
        return ["Never miss the next one",
          "One email every Thursday with the week’s gatherings across London, picked for you."];
      case "practice":
      case "area":
        return [`The week’s ${name}, every Thursday`,
          `All of London’s ${name}, plus a few kindred gatherings, in one weekly email.`];
      case "organizer":
      case "venue":
        return ["More nights like these, every Thursday",
          "One email with the week’s gatherings across London, picked for you."];
      case "tonight":
        return ["Plan the week, not just tonight",
          "One email every Thursday with the week’s gatherings across London, picked for you."];
      default:
        return ["The week ahead, every Thursday",
          "Ceremonies, circles, talks and dance floors across London, in one weekly email."];
    }
  }

  // ---- whether to show at all ----------------------------------------------
  function store(v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(KEY) || "{}");
      localStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      return {};
    }
  }

  // ---- experiments -------------------------------------------------------------
  // Each visitor is put in one arm of each test, kept in localStorage, and
  // every GoatCounter event ends in the arms ("ca-mb"), so the funnel can
  // be split by arm (scripts/signup_report.py). Started 2026-11-30.
  //   callout  a: a button that opens the card
  //            b: the email field in the callout itself
  //   modal    a: the automatic card, centred over a dimmed page
  //            b: the automatic card slides in at the corner (the foot on a
  //               phone), the page still usable; at most once a day
  // (Cards opened by a click are always the centred one.)
  // ?exp=callout-b,modal-a previews arms without changing the visitor's own,
  // and sends GoatCounter nothing.
  // Read a test by all joins per arm, whatever the route: the arms are a
  // random 50/50 split of visitors, while the per-route rates compare
  // unlike things (arm b's card shows once a day; an inline form can take
  // joins from the card).
  const EXP_KEY = "pc-exp";
  const ARMS = ["a", "b"];
  const exp = (() => {
    let v = {};
    try { v = JSON.parse(localStorage.getItem(EXP_KEY) || "{}") || {}; } catch {}
    let fresh = false;
    for (const k of ["callout", "modal"]) {
      if (!ARMS.includes(v[k])) {
        v[k] = Math.random() < 0.5 ? "a" : "b";
        fresh = true;
      }
    }
    if (fresh) {
      try { localStorage.setItem(EXP_KEY, JSON.stringify(v)); } catch {}
    }
    for (const p of (params.get("exp") || "").split(",")) {
      const [k, a] = p.split("-");
      if (k in v && ARMS.includes(a)) v[k] = a;
    }
    return v;
  })();
  const arms = `c${exp.callout}-m${exp.modal}`;
  const SLIDE_GAP_MS = 864e5;
  let tsLoad; // the Turnstile script, loaded once for every form

  // ---- where this visitor came from ------------------------------------------
  // Sent with the sign-up so Kit can record the source as UTM tags. Taken
  // when they land, since by the time the modal opens they've often moved
  // on a page and the referrer is our own site. An arrival from outside
  // (a referrer, or UTM tags) replaces what's kept; a direct visit or a
  // move within the site leaves it be: the last way in that told us
  // anything. Kept apart from pc-signup, and for 30 days.
  const SRC_KEY = "pc-src";
  const AI_MEDIUM = "referral"; // as GA4 files chatgpt.com
  function classify(search, referrer, here) {
    const q = new URLSearchParams(search);
    const utm = {};
    for (const k of ["source", "medium", "campaign", "content", "term"]) {
      const v = (q.get("utm_" + k) || "").trim();
      if (v) utm[k] = v;
    }
    let host = "";
    if (referrer) {
      try {
        const r = new URL(referrer);
        host = r.protocol === "android-app:" ? r.host : r.hostname;
      } catch {}
    }
    host = host.toLowerCase().replace(/^www\./, "");
    if (host === here) host = "";
    // checked in order: Gemini before Google, apps before the web
    const KNOWN = [
      [/^gemini\.google\.com$|^bard\.google\.com$/, "gemini", AI_MEDIUM],
      [/(^|\.)chatgpt\.com$|^chat\.openai\.com$/, "chatgpt", AI_MEDIUM],
      [/(^|\.)perplexity\.ai$/, "perplexity", AI_MEDIUM],
      [/^claude\.ai$/, "claude", AI_MEDIUM],
      [/^copilot\.microsoft\.com$/, "copilot", AI_MEDIUM],
      [/^com\.google\.android\.googlequicksearchbox$/, "google", "organic"],
      // google.com, .co.uk, .com.au, .de… (not com.google.android.gm, Gmail's app)
      [/(^|\.)google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/, "google", "organic"],
      [/(^|\.)bing\.com$/, "bing", "organic"],
      [/(^|\.)duckduckgo\.com$/, "duckduckgo", "organic"],
      [/^search\.brave\.com$/, "brave", "organic"],
      [/(^|\.)ecosia\.org$/, "ecosia", "organic"],
      [/(^|\.)search\.yahoo\.com$/, "yahoo", "organic"],
      [/(^|\.)facebook\.com$|^fb\.me$/, "facebook", "social"],
      [/(^|\.)instagram\.com$/, "instagram", "social"],
      [/^t\.co$|(^|\.)(x|twitter)\.com$/, "x", "social"],
      [/(^|\.)linkedin\.com$|^lnkd\.in$/, "linkedin", "social"],
      [/(^|\.)reddit\.com$/, "reddit", "social"],
    ];
    const known = (h) => {
      for (const [re, source, medium] of KNOWN) if (re.test(h)) return { source, medium };
      return null;
    };
    if (utm.source) {
      // tagged links win; ChatGPT tags its links with a source and no medium
      if (!utm.medium) {
        const k = known(utm.source.toLowerCase().replace(/^www\./, ""));
        if (k) { utm.source = k.source; utm.medium = k.medium; }
        else utm.medium = "referral";
      }
      return utm;
    }
    if (!host) return null; // direct, or within the site
    return known(host) || { source: host, medium: "referral" };
  }
  try {
    const got = classify(location.search, document.referrer, location.hostname.replace(/^www\./, ""));
    if (got && !/email/i.test(got.source + " " + got.medium)) {
      localStorage.setItem(SRC_KEY, JSON.stringify({ ...got, landing: location.pathname, at: Date.now() }));
    } else if (!source()) {
      // nothing kept: an arrival from the weekly email (a forward, say)
      // keeps its tags; with nothing to go on at all it's direct (typed, a
      // bookmark, an app that sends no referrer), so Kit is never left
      // blank. A later arrival from outside replaces either.
      const fallback = got || { source: "direct", medium: "none" };
      localStorage.setItem(SRC_KEY, JSON.stringify({ ...fallback, landing: location.pathname, at: Date.now() }));
    }
  } catch {}
  function source() {
    try {
      const s = JSON.parse(localStorage.getItem(SRC_KEY) || "null");
      if (s && Date.now() - s.at < SNOOZE_MS) return s;
    } catch {}
    return null;
  }

  if (!endpoint && !forced) return;

  // Arrived from the weekly email: a reader already, so remember it and
  // treat them as signed up from here on (see `reader` below).
  if (/email/i.test(params.get("utm_source") || "") ||
      /email/i.test(params.get("utm_medium") || "")) {
    const s = store();
    if (!s.fromEmail) store({ ...s, fromEmail: Date.now() });
  }
  const reader = () => { const s = store(); return !!(s.joined || s.fromEmail); };

  // The header's envelope and the footer link open it on a click, whatever
  // the automatic rules below say: someone who closed it on reflex can
  // still find their way back.
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-signup-open]");
    if (!t) return;
    e.preventDefault();
    show(t.dataset.signupOpen || "link");
  });

  // Where the callout goes: under the event itself on an event page; on a
  // listing, after the second day of events (or the last, when there are
  // fewer), so it's met while browsing rather than at the foot of the page.
  function calloutSpot() {
    const event = document.querySelector(".static-event");
    if (event) return [event, "after"];
    const days = document.querySelectorAll(".day-group:not(.static-related)");
    if (days.length) return [days[days.length > 2 ? 1 : days.length - 1], "after"];
    const explore = document.querySelector(".static-explore");
    return explore ? [explore, "before"] : [null];
  }

  // The callout on event and listing pages: always there (it's found, not
  // pushed), except for subscribers.
  function callout() {
    const [at, where] = calloutSpot();
    if (!at || reader() || document.querySelector(".pcs-callout")) return;
    const [title, body] = calloutCopy();
    const box = document.createElement("section");
    box.className = "pcs-callout";
    box.setAttribute("aria-labelledby", "pcs-callout-title");
    const h = document.createElement("h2");
    h.id = "pcs-callout-title";
    h.textContent = title;
    const p = document.createElement("p");
    p.className = "pcs-callout-body";
    p.textContent = body;
    const fine = document.createElement("p");
    fine.className = "pcs-callout-fine";
    if (exp.callout === "b") {
      // the form right here: one step fewer than opening the card
      const f = signupForm("pcs-callout-email", "Count me in");
      const built = Date.now();
      let began = 0;
      f.email.addEventListener("focus", () => { began = began || Date.now(); });
      fine.append("Free · every Thursday · unsubscribe anytime · ",
        el("a", { href: d.privacy || "privacy/" }, "Privacy"));
      box.classList.add("pcs-callout-inline");
      box.append(h, p, f.form, fine);
      wireForm({
        ...f,
        how: "-callout",
        started: () => began || built,
        onJoined: () => {
          const t = el("h2", { id: "pcs-callout-title" }, "You’re in");
          box.replaceChildren(t, el("p", { class: "pcs-callout-body" },
            "Your first email arrives on Thursday morning."));
        },
      });
    } else {
      const go = document.createElement("button");
      go.type = "button";
      go.className = "pcs-callout-go";
      go.dataset.signupOpen = "callout";
      go.textContent = "Get the weekly email";
      fine.textContent = "Free · every Thursday · unsubscribe anytime";
      box.append(h, p, go, fine);
    }
    at[where](box);
    // seen: half of it on screen, once a page view; the denominator for
    // both arms of the callout test
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => {
        if (!es.some((x) => x.isIntersecting)) return;
        io.disconnect();
        track("seen-callout");
      }, { threshold: 0.5 });
      io.observe(box);
    }
  }
  if (endpoint) {
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", callout, { once: true });
    else callout();
  }

  function autoAllowed() {
    if (forced) return true;
    // crawlers and test robots never see it, even if they sit out the timer
    if (navigator.webdriver ||
        /bot|crawl|spider|slurp|lighthouse|inspection|headless/i.test(navigator.userAgent)) return false;
    if (reader()) return false;
    const s = store();
    if (s.dismissed && Date.now() - s.dismissed < SNOOZE_MS) return false;
    // the slide-in arm doesn't block the page, so it's often just ignored
    // rather than closed: once a day, not on every page
    if (exp.modal === "b" && s.slid && Date.now() - s.slid < SLIDE_GAP_MS) return false;
    return true;
  }
  const auto = autoAllowed();

  let internal = false;
  try {
    internal = !!document.referrer &&
      new URL(document.referrer).host === location.host;
  } catch {}

  // Sent by ChatGPT: it tags the links it cites with utm_source=chatgpt.com
  // (its apps often send no referrer). Google never arrives this way, so
  // the pop-up penalty doesn't come into it: any scroll of their own is
  // enough, no dwell.
  let fromChatGPT = /chatgpt\.com/i.test(params.get("utm_source") || "");
  try {
    fromChatGPT = fromChatGPT ||
      (!!document.referrer && /(^|\.)chatgpt\.com$/i.test(new URL(document.referrer).host));
  } catch {}

  // ---- trigger ---------------------------------------------------------------
  const start = Date.now();
  let scrolled = false;
  let shown = false;

  // Only a person's own scroll counts. Renderers like Google's lay the page
  // out in a very tall window instead of scrolling, so "the page is short"
  // must never pass for "the page was read" — a page too short to scroll
  // only gets the modal on the next page view.
  function onScroll(e) {
    if (scrolled || !e.isTrusted || scrollY < 1) return;
    if (fromChatGPT) {
      shown || whenIdle(show);
      scrolled = true;
      return;
    }
    const room = document.documentElement.scrollHeight - innerHeight;
    if (room > 0 && scrollY / room >= 0.5) {
      scrolled = true;
      maybe();
    }
  }

  function maybe() {
    if (shown || !auto) return;
    if (forced || internal || (scrolled && Date.now() - start >= DWELL_MS)) {
      whenIdle(show);
    }
  }

  function whenIdle(fn) {
    const go = () => setTimeout(fn, forced ? 0 : 1200);
    if (document.readyState === "complete") go();
    else addEventListener("load", go, { once: true });
  }

  if (auto) {
    addEventListener("scroll", onScroll, { passive: true });
    setTimeout(maybe, DWELL_MS);
    maybe();
  }

  // ---- the dialog -----------------------------------------------------------
  let root, lastFocus, slid = false;
  // how this card was opened, as a path suffix: "" for the automatic
  // trigger, else "-callout", "-header", "-link"... so shown, dismissed
  // and joined line up per trigger in GoatCounter
  let via = "";

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v;
      else n.setAttribute(k, v);
    }
    n.append(...kids);
    return n;
  }

  function closeButton() {
    const x = el("button", { class: "pcs-x", type: "button", "aria-label": "Close", "data-close": "" });
    x.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    return x;
  }

  function busyElsewhere() {
    // don't stack on top of the app's own dialogs or an open menu
    return !!document.querySelector(
      'dialog[open], [aria-modal="true"]:not(.pcs)'
    );
  }

  // GoatCounter events, one path per step, page type and experiment arms,
  // so its dashboard shows the funnel: signup/shown/event/ca-ma →
  // signup/joined/event/ca-ma. count.js loads async, so an early event
  // waits a little for it.
  function track(step, tries = 0) {
    if (params.has("exp")) return; // previewing an arm: not a real visit
    const gc = window.goatcounter;
    if (!gc || !gc.count) {
      if (tries < 8) setTimeout(() => track(step, tries + 1), 1000);
      return;
    }
    try {
      gc.count({ path: `signup/${step}/${kind}/${arms}`, title: `Sign-up ${step}: ${kind}`, event: true });
    } catch {}
  }

  // The email field, button, error line, honeypot and Turnstile box: the
  // same for the card and the callout's own form.
  function signupForm(id, label) {
    const email = el("input", {
      class: "pcs-email", id, type: "email", inputmode: "email",
      autocomplete: "email", placeholder: "your email", required: "",
    });
    const go = el("button", { class: "pcs-go", type: "submit" }, label);
    const err = el("p", { class: "pcs-err", id: id + "-err", role: "alert" });
    const ts = el("div", { class: "pcs-ts" });
    const form = el("form", { novalidate: "" },
      el("div", { class: "pcs-row" },
        el("label", { for: id, class: "pcs-sr" }, "Email address"),
        email, go),
      err,
      // honeypot: hidden from people, irresistible to form-filling bots
      el("input", { class: "pcs-hp", name: "website", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" }),
      ts);
    return { form, email, go, err, ts };
  }

  // Turnstile loads only once an email field has focus — nothing
  // third-party touches a page that is merely being read.
  function turnstileReady() {
    if (window.turnstile) return Promise.resolve(true);
    if (!tsLoad) {
      tsLoad = new Promise((resolve) => {
        window.__pcsTs = () => resolve(true);
        const s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__pcsTs&render=explicit";
        s.async = true;
        s.onerror = () => { tsLoad = null; resolve(false); };
        document.head.append(s);
      });
    }
    return tsLoad;
  }

  // A form's behaviour: a Turnstile widget of its own (a token is good for
  // one go), then the post to the worker. how: the trigger's suffix for
  // GoatCounter; started(): when the visitor turned to it, for the
  // worker's too-fast check.
  function wireForm({ form, email, go, err, ts, how, started, onJoined }) {
    let token = "", tokenWait = null;
    const label = go.textContent;
    function challenge() {
      if (!sitekey || tokenWait) return;
      tokenWait = turnstileReady().then((ok) => new Promise((resolve) => {
        if (!ok || !ts.isConnected) return resolve("");
        window.turnstile.render(ts, {
          sitekey,
          appearance: "interaction-only",
          callback: (t) => { token = t; resolve(t); },
          "error-callback": () => resolve(""),
        });
      }));
    }
    email.addEventListener("focus", challenge, { once: true });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const value = email.value.trim();
      const say = (msg) => {
        err.textContent = msg;
        email.setAttribute("aria-invalid", msg ? "true" : "false");
        if (msg) email.setAttribute("aria-describedby", err.id);
      };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
        say("Check that email for a typo?");
        email.focus();
        return;
      }
      say("");
      go.disabled = true;
      go.textContent = "Sending…";
      challenge();
      if (!token && tokenWait) {
        await Promise.race([tokenWait, new Promise((r) => setTimeout(r, 10000))]);
      }
      let ok = false, code = "";
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: value,
            kind,
            page: location.pathname,
            tags,
            src: source(),
            token,
            website: form.querySelector(".pcs-hp").value,
            dwellMs: Date.now() - started(),
          }),
        });
        ok = res.ok;
        if (!ok) code = ((await res.json().catch(() => ({}))).error) || "";
      } catch {}
      if (ok) {
        store({ ...store(), joined: Date.now() });
        track(`joined${how}`);
        document.querySelectorAll(".pcs-callout").forEach((n) => n.contains(form) || n.remove());
        onJoined();
        return;
      }
      track(code === "email" ? "error-email" : "error");
      go.disabled = false;
      go.textContent = label;
      say(code === "email"
        ? "Check that email for a typo?"
        : "That didn’t go through. Please try again in a moment.");
    });
  }

  // how: undefined for the automatic trigger, else what was clicked
  function show(how) {
    if (root) return;
    if (!how && (shown || reader())) return;
    if (!how && !forced && busyElsewhere()) {
      setTimeout(show, 5000);
      return;
    }
    shown = true;
    via = how ? `-${how}` : forced ? "-link" : "";
    // the modal test is about the automatic card; a click always gets the
    // centred one
    slid = !how && !forced && exp.modal === "b";
    if (slid) store({ ...store(), slid: Date.now() });
    track(`shown${via}`);
    lastFocus = document.activeElement;
    const opened = Date.now();
    const [title, body] = copy();

    const f = signupForm("pcs-email", "Count me in");
    f.form.append(el("p", { class: "pcs-fine" }, "Free · every Thursday · unsubscribe anytime · ",
      el("a", { href: (d.privacy || "privacy/") }, "Privacy")));

    const card = el("div", {
      class: "pcs", tabindex: "-1", role: "dialog",
      "aria-modal": slid ? "false" : "true", "aria-labelledby": "pcs-title",
    },
      closeButton(),
      el("h2", { class: "pcs-title", id: "pcs-title" }, title),
      el("p", { class: "pcs-body" }, body),
      f.form,
      el("button", { class: "pcs-no", type: "button", "data-close": "" }, "No thanks"));

    root = slid
      ? el("div", { class: "pcs-root pcs-slide" }, card)
      : el("div", { class: "pcs-root" }, el("div", { class: "pcs-scrim", "data-close": "" }), card);
    document.body.append(root);
    requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add("open")));
    // the slide-in leaves focus where it is: the page is still theirs.
    // Phones: focus the sheet, not the field, so the keyboard doesn't jump
    // up over it before anyone has asked for it
    if (!slid) {
      const narrow = matchMedia("(max-width: 560px)").matches;
      setTimeout(() => (narrow ? card : f.email).focus({ preventScroll: true }), 50);
    }

    root.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) dismiss();
    });
    root.addEventListener("keydown", trap);
    wireForm({ ...f, how: via, started: () => opened, onJoined: () => done(card) });
    swipeToClose(card);
  }

  function trap(e) {
    if (e.key === "Escape") return dismiss();
    if (e.key !== "Tab" || slid) return;
    const f = [...root.querySelectorAll("button, input:not(.pcs-hp), a[href]")]
      .filter((n) => n.offsetParent !== null);
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }

  function swipeToClose(card) {
    let y0 = null;
    card.addEventListener("touchstart", (e) => {
      y0 = card.scrollTop === 0 ? e.touches[0].clientY : null;
    }, { passive: true });
    card.addEventListener("touchend", (e) => {
      if (y0 !== null && e.changedTouches[0].clientY - y0 > 80) dismiss();
      y0 = null;
    }, { passive: true });
  }

  function close() {
    if (!root) return;
    root.classList.remove("open");
    const r = root;
    root = null;
    setTimeout(() => r.remove(), 300);
    if (!slid && lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  function dismiss() {
    const s = store();
    if (!s.joined) {
      store({ ...s, dismissed: Date.now() });
      track(`dismissed${via}`);
    }
    close();
  }

  function done(card) {
    card.replaceChildren(
      closeButton(),
      el("div", { class: "pcs-done-mark", "aria-hidden": "true" }, "✓"),
      el("h2", { class: "pcs-title", id: "pcs-title" }, "You’re in"),
      el("p", { class: "pcs-body" }, "Your first email arrives on Thursday morning."));
    card.querySelector(".pcs-x").focus({ preventScroll: true });
  }
})();
