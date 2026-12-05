/* psyconnect journeys — a day out together across gatherings.

   Runs on /journeys/<date>/ pages (scripts/build_site.py writes them,
   psyconnect only). The page carries that day's gatherings and suggested
   plans as JSON (#journey-data); this turns the static path into an editor.

   The plan lives in the URL fragment, never sent to a server — see the
   format notes above JOURNEY_MAX_MINUTES in build_site.py, which writes the
   suggested plans' fragments. Keep parse()/encode() here in step with
   journey_fragment() there, and travel() with journey_travel(). */

(() => {
  "use strict";
  // ---------- dead thumbnails ----------
  // Thumbs go through wsrv.nl, which some organiser CDNs refuse (Dandelion's
  // r2 host 403s it) though they serve browsers fine. Like setThumb() in
  // web/app.js: retry once with the original (it rides in wsrv's ?url=),
  // then give up to the blank placeholder. One capture listener covers the
  // server-rendered thumbs, the ones drawn here and the picker's.
  function originalOf(src) {
    try {
      const u = new URL(src);
      return u.hostname === "wsrv.nl" ? u.searchParams.get("url") : null;
    } catch (_) {
      return null;
    }
  }
  function thumbFailed(img) {
    const orig = !img.dataset.fellBack && originalOf(img.src);
    if (orig) {
      img.dataset.fellBack = "1"; // a flag, not a src compare: the DOM resolves src
      img.src = orig;
      return;
    }
    const blank = document.createElement("span");
    blank.className = "jr-thumb jr-thumb-none";
    blank.setAttribute("aria-hidden", "true");
    img.replaceWith(blank);
  }
  const isJourneyThumb = (el) => el instanceof HTMLImageElement && (el.classList.contains("jr-thumb") || el.closest(".jr-cand"));
  document.addEventListener("error", (ev) => isJourneyThumb(ev.target) && thumbFailed(ev.target), true);
  // ones that failed before this script ran
  document.querySelectorAll("img.jr-thumb").forEach((img) => {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) thumbFailed(img);
  });

  // ---------- your journeys: the links you've made, kept on this device ----------

  const MINE_KEY = "jr-mine";
  function readMine() {
    try {
      const list = JSON.parse(localStorage.getItem(MINE_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }
  function writeMine(list) {
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify(list.slice(0, 20)));
    } catch (_) {}
    drawBadge();
  }
  function rememberMine(item) {
    writeMine([item, ...readMine().filter((x) => x.u !== item.u)]);
  }
  const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

  // the header icon's count (the page's inline snippet draws it first)
  function drawBadge() {
    const n = readMine().filter((x) => x && x.d >= todayKey()).length;
    document.querySelectorAll(".journeys-toggle").forEach((a) => {
      let b = a.querySelector(".jr-badge");
      if (!n) {
        if (b) b.remove();
        a.setAttribute("aria-label", "Journeys: plan a day out together");
        return;
      }
      if (!b) {
        b = document.createElement("span");
        b.className = "jr-badge";
        a.appendChild(b);
      }
      b.textContent = n;
      a.setAttribute("aria-label", `Journeys: ${n} saved`);
    });
  }

  const mineEl = document.getElementById("jr-mine");
  const gone = /[?&]gone=1\b/.test(location.search);
  function drawMine() {
    if (!mineEl) return;
    const esc0 = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const upcoming = readMine().filter((x) => x.d >= todayKey());
    mineEl.innerHTML =
      (gone ? `<p class="jr-note">That journey link has expired or doesn't exist — start a new one below.</p>` : "") +
      (upcoming.length
        ? `<h2 class="jr-section-title">your journeys</h2><ul class="jr-mine-list">` +
          upcoming
            .map(
              (x) =>
                `<li><a href="${esc0(x.u)}"><strong>${esc0(x.n || "A day together")}</strong>` +
                `<span>${esc0(x.l)}</span></a>` +
                `<button type="button" class="jr-x jr-mine-x" data-forget="${esc0(x.u)}" aria-label="remove ${esc0(x.n || "this journey")} from your journeys">×</button></li>`
            )
            .join("") +
          `</ul><p class="jr-hint">Links you've made on this device. × takes one off this list (the link itself keeps working).</p>`
        : "");
    mineEl.hidden = !upcoming.length && !gone;
  }
  if (mineEl) {
    drawMine();
    mineEl.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-forget]");
      if (!b) return;
      writeMine(readMine().filter((x) => x.u !== b.dataset.forget));
      drawMine();
    });
  }
  // tidy away days gone by, and settle the header count
  try {
    const live = readMine().filter((x) => x && x.d >= todayKey());
    if (live.length !== readMine().length) writeMine(live);
    else drawBadge();
  } catch (_) {}

  const dataEl = document.getElementById("journey-data");
  const root = document.getElementById("journey");
  if (!dataEl || !root) return;

  const DATA = JSON.parse(dataEl.textContent);
  const DAY = DATA.day;
  const POOL = new Map(DATA.pool.map((e) => [e.id, e]));
  const BUFFER = 10;
  const UNKNOWN_TRAVEL = 30;
  const CARTO_KEY = DATA.carto || "";
  const TILES = DATA.tiles || "light_all";

  const todayLondon = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const passed = DAY < todayLondon;

  // ---------- small helpers ----------

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const pad = (n) => String(n).padStart(2, "0");
  // pool times are London-local ISO strings: the clock is in the text
  const clock = (iso) => +iso.slice(11, 13) * 60 + +iso.slice(14, 16);
  const hm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  // your own stop's place, as said: "Café Oto, E8 3DL"
  const ownPlace = (v) => [v.label, v.pc].filter(Boolean).join(", ");
  const pounds = (n) => (Number.isInteger(n) ? `£${n}` : `£${n.toFixed(2)}`);

  function count(name) {
    try {
      if (window.goatcounter && window.goatcounter.count) {
        window.goatcounter.count({ path: "journeys/" + name, title: "journeys: " + name, event: true });
      }
    } catch (_) {}
  }

  function km(a, b) {
    const r = (d) => (d * Math.PI) / 180;
    const [la1, lo1, la2, lo2] = [r(a[0]), r(a[1]), r(b[0]), r(b[1])];
    const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }

  // Mirror of journey_travel() in build_site.py — keep in step.
  function travel(a, b) {
    if (!a || !b) return null;
    const d = km(a, b);
    const street = d * 1.3;
    const walk = Math.round((street / 4.8) * 60);
    if (walk <= 20) return { mode: "walk", min: Math.max(walk, 2), km: d };
    return { mode: "transit", min: Math.round(10 + (street / 18) * 60), km: d };
  }

  function legText(leg) {
    if (!leg) return "travel time unknown — pin the meeting point to work it out";
    if (leg.mode === "walk") return `${leg.min} min walk · ${(leg.km * 1.3).toFixed(1)} km`;
    const dist = leg.km >= 2 ? `${Math.round(leg.km)} km away` : `${leg.km.toFixed(1)} km away`;
    return `~${leg.min} min by tube/bus · ${dist}`;
  }

  function routeLinks(a, b, leg) {
    if (!a || !b) return "";
    const mode = leg && leg.mode === "walk" ? "walking" : "transit";
    const g =
      "https://www.google.com/maps/dir/?api=1&origin=" + a.join(",") + "&destination=" + b.join(",") + "&travelmode=" + mode;
    const c = "https://citymapper.com/directions?startcoord=" + a.join(",") + "&endcoord=" + b.join(",");
    return (
      `<span class="jr-leg-links"><a href="${esc(g)}" target="_blank" rel="noopener" data-count="route-google">Google Maps ↗</a>` +
      `<a href="${esc(c)}" target="_blank" rel="noopener" data-count="route-citymapper">Citymapper ↗</a></span>`
    );
  }

  // ---------- the plan: parse / encode ----------

  const dec = (s) => {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  };
  const enc = (s) => encodeURIComponent(s);

  function parse(hash) {
    if (!hash) return null;
    const params = {};
    for (const part of hash.replace(/^#/, "").split("&")) {
      const i = part.indexOf("=");
      if (i > 0) params[part.slice(0, i)] = part.slice(i + 1);
    }
    if (!params.d && !params.s) return null;
    const plan = {
      day: /^\d{4}-\d{2}-\d{2}$/.test(params.d || "") ? params.d : DAY,
      name: params.n ? dec(params.n) : "",
      // opened from a link someone sent (shareUrl adds it; encode() doesn't)
      shared: params.from === "share",
      stops: [],
    };
    for (const tok of (params.s || "").split(",")) {
      if (!tok) continue;
      if (tok[0] === "e") {
        // e<id>, or e<id>;lat;lng with a meeting point set on the map
        const [id, la, lo] = tok.slice(1).split(";");
        const lat = parseFloat(la);
        const lng = parseFloat(lo);
        plan.stops.push({ type: "e", id, ll: isFinite(lat) && isFinite(lng) ? [lat, lng] : null });
      } else if (tok[0] === "c") {
        const f = tok.slice(1).split(";").map(dec);
        const t = /^\d{4}$/.test(f[0]) ? +f[0].slice(0, 2) * 60 + +f[0].slice(2) : 12 * 60;
        const lat = parseFloat(f[4]);
        const lng = parseFloat(f[5]);
        plan.stops.push({
          type: "c",
          start: t,
          mins: Math.min(Math.max(parseInt(f[1], 10) || 60, 15), 12 * 60),
          name: (f[2] || "Our own stop").slice(0, 80),
          label: (f[3] || "").slice(0, 120),
          ll: isFinite(lat) && isFinite(lng) ? [lat, lng] : null,
          pc: (f[6] || "").slice(0, 10),
        });
      }
    }
    return plan;
  }

  function encode(plan) {
    const parts = ["d=" + plan.day];
    if (plan.name) parts.push("n=" + enc(plan.name));
    const toks = plan.stops.map((s) =>
      s.type === "e"
        ? "e" + s.id + (s.ll ? `;${s.ll[0].toFixed(5)};${s.ll[1].toFixed(5)}` : "")
        : "c" +
          [
            pad(Math.floor(s.start / 60)) + pad(s.start % 60),
            String(s.mins),
            s.name,
            s.label || "",
            s.ll ? s.ll[0].toFixed(5) : "",
            s.ll ? s.ll[1].toFixed(5) : "",
            s.pc || "",
          ]
            .map(enc)
            .join(";")
    );
    parts.push("s=" + toks.join(","));
    return "#" + parts.join("&");
  }

  // a stop with its times and place worked out
  function view(s) {
    if (s.type === "e") {
      const e = POOL.get(s.id);
      if (!e) return { ...s, gone: true, start: null, end: null, ll: null };
      // a meeting point set on the map wins over the listing's location
      return { ...s, ev: e, start: clock(e.s), end: clock(e.e), ll: s.ll || e.ll, moved: !!s.ll, rough: !s.ll && !!e.ap && !!e.ll };
    }
    return { ...s, end: s.start + s.mins };
  }

  function ordered() {
    // idx: where the stop sits in plan.stops, for the edit buttons
    const known = plan.stops.map((s, idx) => ({ ...view(s), idx }));
    // a gathering no longer listed keeps its place at the end
    return known
      .filter((v) => !v.gone)
      .sort((a, b) => a.start - b.start)
      .concat(known.filter((v) => v.gone));
  }

  // ---------- state ----------

  let plan = parse(location.hash);
  if (plan && plan.day !== DAY) {
    // a link to another day pasted onto this page: go to that day's page
    location.replace(`${DATA.base}/journeys/${plan.day}/${location.hash}`);
    return;
  }
  if (!plan) plan = parse(DATA.plans[0] && DATA.plans[0].frag) || { day: DAY, name: "", stops: [] };
  // someone sent this: show the plan, not the planning tools around it —
  // unless it's one of your own (you made its link on this device), and
  // only until the first change, when it becomes your own version
  const mineFrag = encode(plan);
  let sharedView = !!plan.shared && !readMine().some((x) => x.f === mineFrag);
  if (sharedView) document.body.classList.add("jr-shared-view");
  let mode = "path";
  let map = null;
  let mapLayer = null;
  let markers = {};
  // wide screens show the journey and the map side by side, no tabs
  const WIDE = window.matchMedia("(min-width: 1000px)");
  const onWide = () => render();
  if (WIDE.addEventListener) WIDE.addEventListener("change", onWide);
  else if (WIDE.addListener) WIDE.addListener(onWide);

  function save(what, redraw = true) {
    if (sharedView) {
      sharedView = false;
      document.body.classList.remove("jr-shared-view");
      redraw = true;
    }
    try {
      history.replaceState(null, "", encode(plan));
    } catch (_) {
      location.hash = encode(plan);
    }
    if (what) count(what);
    if (redraw) render();
    else updateWhatsapp();
  }

  function updateWhatsapp() {
    const wa = root.querySelector('[data-act="whatsapp"]');
    if (wa) wa.href = "https://wa.me/?text=" + enc(shareText() + "\n" + linkUrl());
    // a link made for an earlier version of the plan no longer matches it
    const box = root.querySelector("[data-sharebox]");
    if (box && (!short || short.frag !== encode(plan))) render();
  }

  // ---------- short links (workers/journeys, on psyconnect.london/j/) ----------

  let short = null; // {frag, url} for the plan as it was when the link was made
  let making = false;

  function linkUrl() {
    return short && short.frag === encode(plan) ? short.url : shareUrl();
  }

  function shareBoxHtml() {
    const ready = short && short.frag === encode(plan);
    if (!ready) {
      return (
        `<div class="jr-actions"><button type="button" class="jr-cta" data-act="link"${making ? " disabled" : ""}>` +
        `${making ? "making your link…" : "send it to your people"}</button></div>`
      );
    }
    return (
      `<div class="jr-sharebox" data-sharebox><p class="jr-label">your link</p>` +
      `<div class="jr-linkrow"><input class="jr-link" readonly value="${esc(short.url)}" aria-label="your journey's link" data-select>` +
      `<button type="button" class="jr-btn" data-act="copy">copy</button></div>` +
      `<div class="jr-actions">` +
      (navigator.share ? `<button type="button" class="jr-cta" data-act="share">share…</button>` : "") +
      `<a class="jr-btn" data-act="whatsapp" href="#" target="_blank" rel="noopener">WhatsApp</a></div>` +
      `<p class="jr-hint">Anyone with the link sees this plan. Change anything and you'll get a new one. It's also kept under "your journeys" on this device.</p></div>`
    );
  }

  async function makeLink() {
    if (making) return;
    making = true;
    render();
    const frag = encode(plan);
    let url = null;
    try {
      const r = await fetch(`${DATA.base}/j/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frag }),
      });
      if (r.ok) url = (await r.json()).url || null;
    } catch (_) {}
    making = false;
    // no short-link service (or it failed): the long link still works
    short = { frag, url: url || shareUrl() };
    count(url ? "link-short" : "link-long");
    rememberMine({ u: short.url, f: frag, n: plan.name, d: DAY, l: DATA.label, t: Date.now() });
    render();
    const input = root.querySelector("[data-select]");
    if (input) input.select();
  }

  // ---------- rendering ----------

  // your own stop's icon, by what it's called (JOURNEY_STOP_ICONS in build_site.py)
  const ICONS = (DATA.icons || []).map(([k, pat, svg]) => [k, new RegExp(pat, "i"), svg]);
  function stopIcon(name) {
    const hit = ICONS.find(([, re]) => re.test(name || ""));
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${hit ? hit[2] : DATA.iconDefault || ""}</svg>`;
  }

  function thumbHtml(v) {
    if (v.type === "c") return `<span class="jr-thumb jr-thumb-own" aria-hidden="true">${stopIcon(v.name)}</span>`;
    if (v.ev && v.ev.img) return `<img class="jr-thumb" src="${esc(v.ev.img)}" alt="" loading="lazy">`;
    return '<span class="jr-thumb jr-thumb-none" aria-hidden="true"></span>';
  }

  function stopHtml(v, idx) {
    const tools = passed
      ? ""
      : v.type === "e"
        ? `<div class="jr-tools"><button type="button" class="jr-tool" data-act="swap" data-i="${idx}">swap</button>` +
          // (no place, or only a rough one: the flag below carries the button)
          (v.ev && (v.moved || (!v.ev.pc && v.ll && !v.rough))
            ? `<button type="button" class="jr-tool" data-act="pin" data-i="${idx}">${v.moved ? "move the meeting point" : "set the meeting point"}</button>`
            : "") +
          `<button type="button" class="jr-tool" data-act="remove" data-i="${idx}" aria-label="remove from the day">remove</button></div>`
        : `<div class="jr-tools"><button type="button" class="jr-tool" data-act="edit" data-i="${idx}">edit</button>` +
          `<button type="button" class="jr-tool" data-act="remove" data-i="${idx}" aria-label="remove from the day">remove</button></div>`;
    if (v.gone) {
      return (
        `<li class="jr-stop jr-gone"><p class="jr-time">—</p><span class="jr-node" aria-hidden="true"></span>` +
        `<div class="jr-card"><span class="jr-thumb jr-thumb-none" aria-hidden="true"></span><div class="jr-body">` +
        `<p class="jr-kind">no longer listed</p><h3 class="jr-title">This gathering has come off the listings</h3>` +
        `<p class="jr-meta">It may have been cancelled or moved — swap in something else.</p>${tools}</div></div></li>`
      );
    }
    if (v.type === "e") {
      const e = v.ev;
      const meta = [e.p, e.pr].filter(Boolean).join(" · ");
      const moved = v.moved
        ? `<p class="jr-moved">📍 meeting point set on the map</p>`
        : !v.ll
          ? `<p class="jr-flag">📍 Not on the map — the listing doesn't say exactly where.` +
            (passed ? "" : ` <button type="button" class="jr-flag-btn" data-act="pin" data-i="${idx}">set the meeting point</button>`) +
            `</p>`
          : v.rough
            ? `<p class="jr-flag jr-flag-rough">📍 Rough location — worked out from the listing's address, so the pin may not be the door. Check the event page before you go.` +
              (passed ? "" : ` <button type="button" class="jr-flag-btn" data-act="pin" data-i="${idx}">set the exact spot</button>`) +
              `</p>`
            : "";
      return (
        `<li class="jr-stop jr-event"${v.pin ? ` data-pin="${v.pin}"` : ""}><p class="jr-time">${hm(v.start)}<span>${hm(v.end)}</span></p>` +
        `<span class="jr-node" aria-hidden="true">${v.pin || ""}</span><div class="jr-card">${thumbHtml(v)}<div class="jr-body">` +
        `<p class="jr-kind">${esc(e.k)}</p><h3 class="jr-title"><a href="${esc(e.u)}">${esc(e.t)}</a></h3>` +
        `<p class="jr-meta">${esc(meta)}</p>${moved}${tools}</div></div></li>`
      );
    }
    return (
      `<li class="jr-stop jr-own"${v.pin ? ` data-pin="${v.pin}"` : ""}><p class="jr-time">${hm(v.start)}<span>${hm(v.end)}</span></p>` +
      `<span class="jr-node" aria-hidden="true">${v.pin || ""}</span><div class="jr-card">${thumbHtml(v)}<div class="jr-body">` +
      `<p class="jr-kind">your own stop</p><h3 class="jr-title">${esc(v.name)}</h3>` +
      `<p class="jr-meta">${esc(ownPlace(v) || (v.ll ? "pinned on the map" : ""))}</p>${tools}</div></div></li>`
    );
  }

  function addHtml(after, label) {
    if (passed) return "";
    return `<button type="button" class="jr-add" data-act="add" data-after="${after}">＋ ${esc(label)}</button>`;
  }

  function pathHtml(views) {
    if (!views.length) {
      return (
        '<div class="jr-empty"><p>Nothing in the day yet.</p>' +
        addHtml(-1, "add the first stop") +
        "</div>"
      );
    }
    const items = [];
    items.push(`<li class="jr-gap jr-gap-edge">${addHtml(-1, "add something before")}</li>`);
    let prevLL = null;
    let prevPlace = "";
    let prevRough = false;
    let prev = null;
    views.forEach((v, i) => {
      if (prev && !v.gone) {
        // into your own stop with no place: no travel to speak of; out of
        // one, the trip is from wherever the group last was
        const into = v.type === "c" && !v.ll;
        const outOf = prev.type === "c" && !prev.ll;
        const leg = into ? null : travel(prevLL, v.ll);
        const need = leg ? leg.min : null;
        const gap = v.start - prev.end;
        let warn = "";
        if (gap < 0) warn = `overlaps by ${-gap} min`;
        else if (need != null && gap < need) warn = `only ${gap} min to get there`;
        const spare = need != null && gap - need >= 45 ? `${gap - need} min free` : "";
        items.push(
          `<li class="jr-leg${warn ? " jr-tight" : ""}"><span class="jr-leg-text">${into ? "" : esc((outOf && leg && prevPlace ? `from ${prevPlace}: ` : "") + legText(leg))}` +
            (leg && (v.rough || prevRough) ? ` <span class="jr-rough-note">· approximate, one end's a rough location</span>` : "") +
            (warn ? ` <strong class="jr-warn">· ${esc(warn)}</strong>` : spare ? ` <span class="jr-spare">· ${esc(spare)}</span>` : "") +
            `</span>${into ? "" : routeLinks(prevLL, v.ll, leg)}${addHtml(i - 1, "add a stop here")}</li>`
        );
      }
      items.push(stopHtml(v, v.idx));
      if (!v.gone) {
        prev = v;
        if (v.ll) {
          prevLL = v.ll;
          prevPlace = v.ev ? v.ev.p : v.label || v.pc;
          prevRough = !!v.rough;
        }
      }
    });
    items.push(`<li class="jr-gap jr-gap-edge">${addHtml(views.length - 1, "add something after")}</li>`);
    return `<ol class="jr-path">${items.join("")}</ol>`;
  }

  function summary(views) {
    const evs = views.filter((v) => v.ev);
    let total = 0;
    let unknown = 0;
    for (const v of evs) {
      if (v.ev.pm == null) unknown++;
      else total += v.ev.pm;
    }
    let cost = !total && !unknown ? "free" : total ? pounds(total) : "";
    if (unknown) cost += (cost ? " + " : "") + `${unknown} price${unknown > 1 ? "s" : ""} to check`;
    let dist = 0;
    let last = null;
    for (const v of views) {
      if (!v.ll) continue;
      if (last) dist += km(last, v.ll) * 1.3;
      last = v.ll;
    }
    const timed = views.filter((v) => !v.gone);
    const span = timed.length ? `${hm(timed[0].start)}–${hm(Math.max(...timed.map((v) => v.end)))}` : "";
    const bits = [
      span,
      `${evs.length} gathering${evs.length === 1 ? "" : "s"}`,
      evs.length ? `tickets ${cost}` : "",
      dist >= 0.5 ? `~${dist.toFixed(1)} km between` : "",
    ].filter(Boolean);
    return bits.map((b) => `<span>${esc(b)}</span>`).join("");
  }

  function bookHtml(views) {
    const evs = views.filter((v) => v.ev);
    if (!evs.length || passed) return "";
    const rows = evs
      .map((v) => {
        const k = "jr-booked:" + v.id;
        let done = false;
        try {
          done = localStorage.getItem(k) === "1";
        } catch (_) {}
        return (
          `<li class="${done ? "done" : ""}"><label><input type="checkbox" data-book="${esc(v.id)}"${done ? " checked" : ""}>` +
          `<span>${hm(v.start)} · ${esc(v.ev.t)}</span></label>` +
          (v.ev.x
            ? `<a href="${esc(v.ev.x)}" target="_blank" rel="noopener" data-count="book">${esc(v.ev.pr || "tickets")} ↗</a>`
            : `<span class="jr-dim">details as posted</span>`) +
          "</li>"
        );
      })
      .join("");
    return (
      `<section class="jr-book"><h2 class="jr-h2">book your places</h2>` +
      `<p class="jr-hint">Each one books on its host's own page. Tick them off as you go (the ticks stay on this device only).</p>` +
      `<ul>${rows}</ul></section>`
    );
  }

  function altsHtml() {
    if (passed || sharedView || !DATA.plans.length) return "";
    const cards = DATA.plans
      .map(
        (p, i) =>
          `<button type="button" class="jr-alt" data-act="plan" data-i="${i}"><span class="jr-alt-k">${i ? "or try" : "the suggested day"}</span>` +
          `<strong>${esc(p.title)}</strong><span class="jr-dim">${esc(p.cost)}</span></button>`
      )
      .join("");
    return (
      `<section class="jr-alts"><h2 class="jr-h2">start from a suggestion</h2><div class="jr-alt-row">${cards}` +
      `<button type="button" class="jr-alt" data-act="blank"><span class="jr-alt-k">or</span><strong>start from scratch</strong>` +
      `<span class="jr-dim">an empty day</span></button></div></section>`
    );
  }

  // a named day takes the page's heading, with its date under it
  const titleEl = document.getElementById("jr-title");
  const dateEl = document.getElementById("jr-date");
  const defaultTitle = titleEl ? titleEl.textContent : "";
  const defaultDocTitle = document.title;
  function updateHeading() {
    if (!titleEl) return;
    titleEl.textContent = plan.name || defaultTitle;
    if (dateEl) dateEl.hidden = !plan.name;
    document.title = plan.name ? `${plan.name} · ${DATA.label}` : defaultDocTitle;
  }

  function render() {
    updateHeading();
    const views = ordered();
    // map pin numbers, shared by the path's nodes and the map
    let pinN = 0;
    for (const v of views) if (v.ll && !v.gone) v.pin = ++pinN;
    const wide = WIDE.matches;
    root.classList.toggle("jr-wide", wide);
    const title = plan.name || `A day together, ${DATA.label}`;
    const head = sharedView
      ? ""
      : passed
        ? `<h2 class="jr-plan-name">${esc(title)}</h2>`
        : `<label class="jr-label" for="jr-name">your day</label><input id="jr-name" class="jr-plan-name" value="${esc(plan.name)}" placeholder="name your day (optional)" maxlength="60" data-form="name">`;
    const tabs =
      `<div class="jr-tabs" role="tablist" aria-label="view">` +
      `<button type="button" role="tab" aria-selected="${mode === "path"}" data-act="mode" data-mode="path">the journey</button>` +
      `<button type="button" role="tab" aria-selected="${mode === "map"}" data-act="mode" data-mode="map">on the map</button></div>`;
    const main =
      (head ? `<div class="jr-top">${head}</div>` : "") +
      `<div class="jr-sum">${summary(views)}</div>` +
      (wide ? pathHtml(views) : tabs + (mode === "path" ? pathHtml(views) : `<div class="jr-map" id="jr-map"></div><ol class="jr-map-key">${mapKey(views)}</ol>`)) +
      (passed
        ? ""
        : shareBoxHtml() + `<p class="jr-status" id="jr-status" role="status" aria-live="polite"></p>`) +
      bookHtml(views) +
      altsHtml();
    root.innerHTML = wide
      ? `<div class="jr-cols"><div class="jr-col-main">${main}</div>` +
        `<aside class="jr-col-map" aria-label="the day on a map"><div class="jr-map" id="jr-map"></div>` +
        (pinN < views.filter((v) => !v.gone).length ? `<p class="jr-hint">Stops without a place aren't on the map.</p>` : "") +
        `</aside></div>`
      : main;
    updateWhatsapp();
    if (wide || mode === "map") drawMap(views);
  }

  function mapKey(views) {
    let n = 0;
    return views
      .filter((v) => !v.gone)
      .map((v) => {
        const label = v.ev ? v.ev.t : v.name;
        const num = v.ll ? String(++n) : "·";
        return `<li class="${v.type === "c" ? "own" : ""}${v.ll ? "" : " nopin"}"><span class="jr-pin-num">${num}</span>${hm(v.start)} ${esc(label)}${v.ll ? "" : ' <span class="jr-dim">(no location to pin)</span>'}</li>`;
      })
      .join("");
  }

  // ---------- map view ----------

  function drawMap(views) {
    const el = document.getElementById("jr-map");
    const go = () => {
      if (map) {
        map.remove();
        map = null;
      }
      map = window.L.map(el, { scrollWheelZoom: false }).setView([51.5072, -0.1276], 11);
      tileLayer().addTo(map);
      mapLayer = window.L.layerGroup().addTo(map);
      markers = {};
      const pts = [];
      let n = 0;
      // stops at the same place (a venue you come back to) share one pin
      const groups = new Map();
      for (const v of views) {
        if (!v.ll || v.gone) continue;
        n++;
        pts.push(v.ll);
        const key = v.ll[0].toFixed(4) + "," + v.ll[1].toFixed(4);
        if (!groups.has(key)) groups.set(key, { ll: v.ll, items: [] });
        groups.get(key).items.push({ n, v });
      }
      for (const g of groups.values()) {
        const nums = g.items.map((x) => x.n).join("·");
        const own = g.items.every((x) => x.v.type === "c");
        const rough = g.items.every((x) => x.v.rough);
        const w = 30 + 14 * (g.items.length - 1);
        const icon = window.L.divIcon({
          className: "",
          html: `<span class="jr-pin${own ? " own" : ""}${rough ? " rough" : ""}" style="width:${w}px;border-radius:15px">${nums}</span>`,
          iconSize: [w, 30],
          iconAnchor: [w / 2, 15],
        });
        const popup =
          g.items.map(({ v }) => `<strong>${hm(v.start)}–${hm(v.end)}</strong> ${esc(v.ev ? v.ev.t : v.name)}`).join("<br>") +
          (rough ? `<br><span class="jr-rough-note">rough location — check the event page</span>` : "");
        const where = g.items.map(({ v }) => (v.ev ? v.ev.p : ownPlace(v))).find(Boolean);
        const marker = window.L.marker(g.ll, { icon })
          .bindPopup(popup + (where ? `<br><span class="jr-dim">${esc(where)}</span>` : ""), { autoPan: false })
          .addTo(mapLayer);
        for (const { n: k } of g.items) markers[k] = marker;
      }
      if (pts.length > 1) {
        const css = getComputedStyle(document.documentElement);
        window.L.polyline(pts, { color: css.getPropertyValue("--peach").trim() || "#6d4160", weight: 3, dashArray: "2 8", lineCap: "round" }).addTo(mapLayer);
        map.fitBounds(pts, { padding: [40, 40], animate: false });
      } else if (pts.length === 1) {
        map.setView(pts[0], 14, { animate: false });
      }
      setTimeout(() => map && map.invalidateSize(), 60);
    };
    withLeaflet(go, () => (el.innerHTML = '<p class="jr-hint">the map wouldn\'t load — try again later.</p>'));
  }

  let leafletWaiters = null;
  function withLeaflet(ok, fail) {
    if (window.L) return ok();
    if (leafletWaiters) return leafletWaiters.push([ok, fail]);
    leafletWaiters = [[ok, fail]];
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload = () => leafletWaiters.splice(0).forEach(([o]) => o());
    s.onerror = () => {
      leafletWaiters.splice(0).forEach(([, f]) => f && f());
      leafletWaiters = null;
    };
    document.head.appendChild(s);
  }

  function tileLayer() {
    return window.L.tileLayer(
      `https://{s}.basemaps.cartocdn.com/rastertiles/${TILES}/{z}/{x}/{y}{r}.png` + (CARTO_KEY ? `?key=${enc(CARTO_KEY)}` : ""),
      {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: "abcd",
        maxZoom: 19,
      }
    );
  }

  // ---------- sharing ----------

  function shareUrl() {
    return `${DATA.base}/journeys/${DAY}/${encode(plan)}&from=share`;
  }

  function shareText(views) {
    const name = plan.name || `A day together, ${DATA.label}`;
    const lines = (views || ordered())
      .filter((v) => !v.gone)
      .map((v) => `${hm(v.start)} ${v.ev ? v.ev.t : v.name}`);
    return `${name}\n${lines.join("\n")}\n\nThe plan (swap anything you like):`;
  }

  function status(msg) {
    const el = document.getElementById("jr-status");
    if (!el) return;
    el.textContent = msg;
    clearTimeout(status.t);
    status.t = setTimeout(() => (el.textContent = ""), 3500);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(linkUrl());
      status("link copied — paste it to your friends");
    } catch (_) {
      window.prompt("copy this link", linkUrl());
    }
  }

  async function share() {
    count("share");
    if (navigator.share) {
      try {
        await navigator.share({ title: plan.name || `A day together, ${DATA.label}`, text: shareText(), url: linkUrl() });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    copyLink();
  }

  // ---------- the add / swap sheet ----------

  const sheet = document.createElement("dialog");
  sheet.className = "jr-sheet";
  document.body.appendChild(sheet);

  // the free window around a place in the day: after `after` (a views
  // index, -1 = start of day), before the stop that follows it
  function windowAfter(views, after) {
    const live = views.filter((v) => !v.gone);
    let prev = null;
    if (after >= 0) prev = views[after] && !views[after].gone ? views[after] : live[live.length - 1] || null;
    const next = prev ? live[live.indexOf(prev) + 1] || null : live[0] || null;
    return { prev, next };
  }

  function candidates(prev, next, skipId) {
    const inPlan = new Set(plan.stops.filter((s) => s.type === "e").map((s) => s.id));
    const fits = [];
    const other = [];
    for (const e of POOL.values()) {
      if (inPlan.has(e.id) && e.id !== skipId) continue;
      if (e.id === skipId) continue;
      const s = clock(e.s);
      const en = clock(e.e);
      const inLeg = prev ? travel(prev.ll, e.ll) : null;
      const outLeg = next ? travel(e.ll, next.ll) : null;
      const okIn = !prev || s >= prev.end + (inLeg ? inLeg.min : UNKNOWN_TRAVEL) + BUFFER;
      const okOut = !next || en + (outLeg ? outLeg.min : UNKNOWN_TRAVEL) + BUFFER <= next.start;
      const dist = (inLeg ? inLeg.km : prev && prev.ll ? 8 : 0) + (outLeg ? outLeg.km : next && next.ll ? 8 : 0);
      const row = { e, s, en, dist, near: inLeg || outLeg };
      (okIn && okOut ? fits : other).push(row);
    }
    fits.sort((a, b) => a.dist - b.dist || a.s - b.s);
    other.sort((a, b) => a.s - b.s);
    return { fits, other };
  }

  function candHtml(row) {
    const e = row.e;
    const near =
      row.near && row.near.km < 50 ? `<span class="jr-near">${row.near.mode === "walk" ? "walkable" : `~${row.near.min} min away`}</span>` : "";
    return (
      `<li><button type="button" class="jr-cand" data-pick="${esc(e.id)}">` +
      (e.img ? `<img src="${esc(e.img)}" alt="" loading="lazy">` : '<span class="jr-thumb jr-thumb-none"></span>') +
      `<span class="jr-cand-body"><span class="jr-cand-time">${hm(row.s)}–${hm(row.en)} · ${esc(e.k)}</span>` +
      `<strong>${esc(e.t)}</strong><span class="jr-dim">${esc([e.p, e.pr].filter(Boolean).join(" · "))}</span></span>${near}</button></li>`
    );
  }

  const QUICK = ["Lunch", "Coffee", "Picnic", "Walk in the park", "Fire jam", "Garden hangout", "At someone's home", "Dinner", "Pub"];
  const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

  function openSheet(opts) {
    // opts: {after} to add, {swapIndex} to swap an event, {editIndex} to edit own stop
    const views = ordered();
    const editing = opts.editIndex != null ? plan.stops[opts.editIndex] : null;
    const swapping = opts.swapIndex != null ? plan.stops[opts.swapIndex] : null;
    const skipView = swapping ? views.find((v) => v.type === "e" && v.id === swapping.id) : null;
    let prev = null;
    let next = null;
    if (swapping && skipView && !skipView.gone) {
      const live = views.filter((v) => !v.gone && v !== skipView);
      prev = live.filter((v) => v.start < skipView.start).pop() || null;
      next = live.find((v) => v.start >= skipView.start) || null;
    } else if (!swapping && !editing) {
      ({ prev, next } = windowAfter(views, opts.after));
    }
    const { fits, other } = candidates(prev, next, swapping ? swapping.id : null);
    const tab = editing ? "own" : opts.tab || "events";
    const winText =
      prev && next
        ? `between ${hm(prev.end)} and ${hm(next.start)}`
        : prev
          ? `after ${hm(prev.end)}`
          : next
            ? `before ${hm(next.start)}`
            : "on the day";
    const defStart = editing
      ? editing.start
      : prev
        ? Math.ceil((prev.end + 15) / 15) * 15
        : next
          ? Math.max(8 * 60, Math.floor((next.start - 75) / 15) * 15)
          : 12 * 60;
    const seenPlace = new Set();
    const nearChips = views
      .filter((v) => v.ev && v.ll)
      .filter((v) => {
        const k = v.ev.p || v.ev.t;
        if (seenPlace.has(k)) return false;
        seenPlace.add(k);
        return true;
      })
      .slice(0, 4)
      .map((v) => `<button type="button" class="jr-chip" data-near="${esc(v.id)}">near ${esc(v.ev.p || v.ev.t.slice(0, 24))}</button>`)
      .join("");
    const heading = swapping ? "swap this gathering" : editing ? "edit your stop" : "add to your day";
    sheet.innerHTML =
      `<form method="dialog" class="jr-sheet-in">` +
      `<header class="jr-sheet-head"><h2>${heading}</h2><button type="button" class="jr-x jr-close" data-close aria-label="close">×</button></header>` +
      (swapping || editing
        ? ""
        : `<div class="jr-tabs" role="tablist"><button type="button" role="tab" aria-selected="${tab === "events"}" data-tab="events">a gathering</button>` +
          `<button type="button" role="tab" aria-selected="${tab === "own"}" data-tab="own">your own stop</button></div>`) +
      `<div class="jr-pane" data-pane="events"${tab === "events" ? "" : " hidden"}>` +
      `<p class="jr-hint">${fits.length ? `fits ${winText}, nearest first` : `nothing fits ${winText} exactly`}</p>` +
      `<ul class="jr-cands">${fits.map(candHtml).join("")}</ul>` +
      (other.length
        ? `<details class="jr-more"${fits.length ? "" : " open"}><summary>other times that day (${other.length})</summary><ul class="jr-cands">${other.map(candHtml).join("")}</ul></details>`
        : "") +
      `</div>` +
      `<div class="jr-pane" data-pane="own"${tab === "own" ? "" : " hidden"}>` +
      `<p class="jr-hint">Lunch, a café, a fire jam, a few hours in someone's garden — anything the group does together.</p>` +
      `<div class="jr-chips">${QUICK.map((q) => `<button type="button" class="jr-chip jr-chip-icon" data-quick="${esc(q)}">${stopIcon(q)}${esc(q)}</button>`).join("")}</div>` +
      `<label class="jr-field"><span>what</span><input name="name" maxlength="80" required placeholder="Lunch at …" value="${esc(editing ? editing.name : "")}"></label>` +
      `<div class="jr-row"><label class="jr-field"><span>from</span><input name="start" type="time" step="900" required value="${hm(defStart)}"></label>` +
      `<label class="jr-field"><span>for</span><select name="mins">${[30, 45, 60, 90, 120, 180, 240]
        .map((m) => `<option value="${m}"${(editing ? editing.mins : 60) === m ? " selected" : ""}>${m < 60 ? m + " min" : m / 60 + (m === 60 ? " hour" : " hours")}</option>`)
        .join("")}</select></label></div>` +
      `<label class="jr-field"><span>place <em>(optional)</em></span><input name="place" maxlength="120" autocomplete="off" placeholder="start typing — a café, a park, a pub…" value="${esc(editing ? editing.label : "")}"></label>` +
      `<ul class="jr-suggest" data-suggest hidden></ul>` +
      `<label class="jr-field jr-field-pc"><span>postcode <em>(optional)</em></span><input name="pc" maxlength="10" autocomplete="off" placeholder="e.g. E8 3PH" value="${esc(editing ? editing.pc || "" : "")}"></label>` +
      `<div class="jr-chips"><button type="button" class="jr-chip jr-chip-map" data-pick-map>📍 pick on the map</button>${nearChips}</div>` +
      `<p class="jr-pinned" data-pinned${editing && editing.ll ? "" : " hidden"}>📍 on the map</p>` +
      `<input type="hidden" name="lat" value="${editing && editing.ll ? editing.ll[0] : ""}"><input type="hidden" name="lng" value="${editing && editing.ll ? editing.ll[1] : ""}">` +
      `<p class="jr-status" data-sheet-status></p>` +
      `<button type="submit" class="jr-cta" value="own">${editing ? "save" : "add to the day"}</button></div>` +
      `</form>`;
    sheet.dataset.swap = swapping ? opts.swapIndex : "";
    sheet.dataset.edit = editing ? opts.editIndex : "";
    sheet.showModal();
    count(swapping ? "swap-open" : editing ? "edit-open" : "add-open");
  }

  sheet.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t === sheet || t.closest("[data-close]")) return sheet.close();
    const tab = t.closest("[data-tab]");
    if (tab) {
      sheet.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b === tab));
      sheet.querySelectorAll("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== tab.dataset.tab));
      return;
    }
    const pick = t.closest("[data-pick]");
    if (pick) {
      const id = pick.dataset.pick;
      if (sheet.dataset.swap !== "") plan.stops[+sheet.dataset.swap] = { type: "e", id };
      else plan.stops.push({ type: "e", id });
      sheet.close();
      save(sheet.dataset.swap !== "" ? "swap" : "add-event");
      return;
    }
    const quick = t.closest("[data-quick]");
    if (quick) {
      sheet.querySelector('[name="name"]').value = quick.dataset.quick;
      return;
    }
    const near = t.closest("[data-near]");
    if (near) {
      const e = POOL.get(near.dataset.near);
      if (e && e.ll) {
        setPlace("near " + (e.p || e.t), "", e.ll);
      }
      return;
    }
    if (t.closest("[data-pick-map]")) {
      // somewhere with no address: a spot in a park, a corner of the heath
      const f = sheet.querySelector("form");
      const cur = f.lat.value && f.lng.value ? [+f.lat.value, +f.lng.value] : null;
      const nearby = ordered().find((v) => v.ll);
      openPinPicker({
        title: "where is it?",
        text: "Tap the map where you'll be (or search), then drag the pin to fine-tune.",
        current: cur,
        start: nearby ? nearby.ll : null,
        onSave: (ll) => setPlace(null, null, ll),
        onReset: cur ? () => setPlace(null, null, null) : null,
      });
      count("own-pin-open");
      return;
    }
    const sug = t.closest("[data-place]");
    if (sug) {
      const r = suggestions[+sug.dataset.place];
      if (r) setPlace(r.name, r.pc, r.ll);
      hideSuggest();
    }
  });

  function setPlace(name, pc, ll) {
    const f = sheet.querySelector("form");
    if (name != null) f.place.value = name;
    if (pc != null) f.pc.value = pc;
    f.lat.value = ll ? ll[0] : "";
    f.lng.value = ll ? ll[1] : "";
    const pin = sheet.querySelector("[data-pinned]");
    if (pin) pin.hidden = !ll;
  }

  // ---------- place search (OpenStreetMap, via Photon: free, no key) ----------

  let suggestions = [];
  let suggestTimer = 0;
  let suggestSeq = 0;
  const LONDON_BBOX = "-0.56,51.28,0.33,51.70";

  function hideSuggest() {
    const ul = sheet.querySelector("[data-suggest]");
    if (ul) ul.hidden = true;
  }

  async function photon(q) {
    const url =
      "https://photon.komoot.io/api/?limit=5&lang=en&lat=51.507&lon=-0.128&bbox=" + LONDON_BBOX + "&q=" + enc(q);
    let feats = [];
    try {
      const r = await fetch(url);
      feats = (await r.json()).features || [];
    } catch (_) {
      return null;
    }
    return feats
      .map((f) => {
        const p = f.properties || {};
        const c = (f.geometry && f.geometry.coordinates) || [];
        const street = [p.housenumber, p.street].filter(Boolean).join(" ");
        return {
          name: p.name || street,
          detail: [p.name ? street : "", p.district || p.locality || p.city].filter(Boolean).join(", "),
          pc: p.postcode || "",
          ll: c.length === 2 ? [+c[1].toFixed(5), +c[0].toFixed(5)] : null,
        };
      })
      .filter((r) => r.name && r.ll);
  }

  async function searchPlaces(q) {
    const seq = ++suggestSeq;
    const found = await photon(q);
    if (!found || seq !== suggestSeq) return; // failed, or a newer search has gone out
    suggestions = found;
    const ul = sheet.querySelector("[data-suggest]");
    if (!ul) return;
    ul.innerHTML = suggestions
      .map(
        (r, i) =>
          `<li><button type="button" data-place="${i}"><strong>${esc(r.name)}</strong>` +
          `<span>${esc([r.detail, r.pc].filter(Boolean).join(" · "))}</span></button></li>`
      )
      .join("");
    ul.hidden = !suggestions.length;
  }

  // typing a place or a postcode drops the pin until one is picked or found
  sheet.addEventListener("input", (ev) => {
    const n = ev.target.name;
    if (n !== "place" && n !== "pc") return;
    setPlace(null, null, null);
    if (n === "place") {
      clearTimeout(suggestTimer);
      const q = ev.target.value.trim();
      if (q.length < 3) return hideSuggest();
      suggestTimer = setTimeout(() => searchPlaces(q), 300);
    }
  });

  sheet.addEventListener("submit", async (ev) => {
    const btn = ev.submitter;
    if (!btn || btn.value !== "own") return;
    ev.preventDefault();
    const f = sheet.querySelector("form");
    const name = f.name.value.trim();
    if (!name) return f.name.focus();
    const [h, m] = f.start.value.split(":").map(Number);
    let place = f.place.value.trim();
    let pc = f.pc.value.trim().toUpperCase();
    // a postcode typed into the place box
    if (!pc && POSTCODE.test(place)) {
      pc = place.toUpperCase();
      place = "";
    }
    let ll = f.lat.value && f.lng.value ? [+f.lat.value, +f.lng.value] : null;
    if (!ll && POSTCODE.test(pc)) {
      const st = sheet.querySelector("[data-sheet-status]");
      st.textContent = "finding that postcode…";
      try {
        const r = await fetch("https://api.postcodes.io/postcodes/" + enc(pc.replace(/\s+/g, "")));
        const j = await r.json();
        if (j && j.result) {
          ll = [+j.result.latitude.toFixed(5), +j.result.longitude.toFixed(5)];
          pc = j.result.postcode || pc;
        }
        else {
          st.textContent = "couldn't find that postcode — saved without a pin";
        }
      } catch (_) {
        st.textContent = "couldn't look that up — saved without a pin";
      }
    }
    const stop = { type: "c", start: (h || 0) * 60 + (m || 0), mins: +f.mins.value, name, label: place, pc, ll };
    if (sheet.dataset.edit !== "") plan.stops[+sheet.dataset.edit] = stop;
    else plan.stops.push(stop);
    sheet.close();
    save(sheet.dataset.edit !== "" ? "edit-own" : "add-own");
  });

  // ---------- meeting point: pin an event's real spot on a map ----------
  // For listings whose location is vague ("Hampstead Heath" puts the pin in
  // the middle of the heath): the spot is kept in the link, for this plan only.

  const pinSheet = document.createElement("dialog");
  pinSheet.className = "jr-sheet jr-pin-sheet";
  document.body.appendChild(pinSheet);
  let pinMap = null;
  let pinMarker = null;
  let pinFound = [];
  let pinTimer = 0;

  // ctx: {title, text, placeholder, start, current, ref, refLabel, resetLabel, onSave(ll), onReset()}
  let pinCtx = null;

  function openPinPicker(ctx) {
    pinCtx = ctx;
    pinSheet.innerHTML =
      `<div class="jr-sheet-in">` +
      `<header class="jr-sheet-head"><h2>${esc(ctx.title)}</h2><button type="button" class="jr-x jr-close" data-close aria-label="close">×</button></header>` +
      `<p class="jr-hint">${ctx.text}</p>` +
      `<label class="jr-field"><span>search <em>(optional)</em></span><input data-pin-q autocomplete="off" placeholder="${esc(ctx.placeholder || "a park, a street, a landmark…")}"></label>` +
      `<ul class="jr-suggest" data-pin-suggest hidden></ul>` +
      `<div class="jr-pin-map" id="jr-pin-map"></div>` +
      `<div class="jr-pin-actions"><button type="button" class="jr-cta" data-pin-save disabled>use this spot</button>` +
      (ctx.onReset ? `<button type="button" class="jr-btn" data-pin-reset>${esc(ctx.resetLabel || "remove the pin")}</button>` : "") +
      `</div></div>`;
    pinSheet.showModal();
    const start = ctx.current || ctx.start;
    withLeaflet(
      () => {
        if (pinMap) pinMap.remove();
        pinMap = window.L.map("jr-pin-map", { scrollWheelZoom: true }).setView(start || [51.5072, -0.1276], start ? 15 : 11, { animate: false });
        tileLayer().addTo(pinMap);
        pinMarker = null;
        if (ctx.current) placePin(ctx.current);
        else if (ctx.ref) {
          // what the map was going on before, for reference
          window.L.circleMarker(ctx.ref, { radius: 7, color: "#8a5f14", weight: 2, fillOpacity: 0.15 })
            .bindTooltip(ctx.refLabel || "", { direction: "top" })
            .addTo(pinMap);
        }
        pinMap.on("click", (ev) => placePin([ev.latlng.lat, ev.latlng.lng]));
        setTimeout(() => pinMap && pinMap.invalidateSize(), 60);
      },
      () => (document.getElementById("jr-pin-map").innerHTML = '<p class="jr-hint">the map wouldn\'t load — try again later.</p>')
    );
  }

  // an event's real meeting point
  function openPinSheet(i) {
    const s = plan.stops[i];
    const e = s && POOL.get(s.id);
    if (!e) return;
    count("pin-open");
    openPinPicker({
      title: "where are you meeting?",
      text: `<strong>${esc(e.t)}</strong> is listed at ${esc(e.p || "an unclear spot")}. Tap the map where the group will actually meet (or search), then drag the pin to fine-tune.`,
      placeholder: "e.g. Parliament Hill, Kenwood House…",
      current: s.ll,
      start: e.ll,
      ref: e.ll,
      refLabel: "listed here",
      resetLabel: "back to the listed location",
      onSave: (ll) => {
        s.ll = ll;
        save("pin-set");
      },
      onReset: s.ll
        ? () => {
            s.ll = null;
            save("pin-reset");
          }
        : null,
    });
  }

  function placePin(ll) {
    if (!pinMap) return;
    const icon = window.L.divIcon({ className: "", html: '<span class="jr-pin">📍</span>', iconSize: [30, 30], iconAnchor: [15, 15] });
    if (!pinMarker) {
      pinMarker = window.L.marker(ll, { icon, draggable: true }).addTo(pinMap);
    } else pinMarker.setLatLng(ll);
    const btn = pinSheet.querySelector("[data-pin-save]");
    if (btn) btn.disabled = false;
  }

  pinSheet.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t === pinSheet || t.closest("[data-close]")) return pinSheet.close();
    const sug = t.closest("[data-pin-place]");
    if (sug) {
      const r = pinFound[+sug.dataset.pinPlace];
      if (r && pinMap) {
        pinMap.setView(r.ll, 16, { animate: false });
        placePin(r.ll);
      }
      pinSheet.querySelector("[data-pin-suggest]").hidden = true;
      return;
    }
    if (!pinCtx) return;
    if (t.closest("[data-pin-save]") && pinMarker) {
      const p = pinMarker.getLatLng();
      const ctx = pinCtx;
      pinSheet.close();
      ctx.onSave([+p.lat.toFixed(5), +p.lng.toFixed(5)]);
    } else if (t.closest("[data-pin-reset]") && pinCtx.onReset) {
      const ctx = pinCtx;
      pinSheet.close();
      ctx.onReset();
    }
  });

  pinSheet.addEventListener("input", (ev) => {
    if (!ev.target.matches("[data-pin-q]")) return;
    clearTimeout(pinTimer);
    const q = ev.target.value.trim();
    const ul = pinSheet.querySelector("[data-pin-suggest]");
    if (q.length < 3) return (ul.hidden = true);
    pinTimer = setTimeout(async () => {
      const found = await photon(q);
      if (!found) return;
      pinFound = found;
      ul.innerHTML = found
        .map(
          (r, i) =>
            `<li><button type="button" data-pin-place="${i}"><strong>${esc(r.name)}</strong>` +
            `<span>${esc([r.detail, r.pc].filter(Boolean).join(" · "))}</span></button></li>`
        )
        .join("");
      ul.hidden = !found.length;
    }, 300);
  });

  // ---------- events on the page ----------

  root.addEventListener("click", (ev) => {
    const counted = ev.target.closest("[data-count]");
    if (counted) count(counted.dataset.count);
    const b = ev.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "whatsapp") {
      updateWhatsapp();
      count("whatsapp");
      return; // the link itself does the rest
    }
    ev.preventDefault();
    if (act === "mode") {
      mode = b.dataset.mode;
      count("view-" + mode);
      render();
    } else if (act === "remove") {
      plan.stops.splice(+b.dataset.i, 1);
      save("remove");
    } else if (act === "swap") {
      openSheet({ swapIndex: +b.dataset.i });
    } else if (act === "edit") {
      openSheet({ editIndex: +b.dataset.i });
    } else if (act === "pin") {
      openPinSheet(+b.dataset.i);
    } else if (act === "add") {
      openSheet({ after: +b.dataset.after });
    } else if (act === "plan") {
      const p = parse(DATA.plans[+b.dataset.i].frag);
      if (p) {
        plan = { ...p, name: plan.name };
        save("plan-" + b.dataset.i);
      }
    } else if (act === "blank") {
      plan = { ...plan, stops: [] };
      save("blank");
    } else if (act === "link") {
      makeLink();
    } else if (act === "share") {
      share();
    } else if (act === "copy") {
      count("copy");
      copyLink();
    }
  });

  root.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.matches("[data-book]")) {
      try {
        localStorage.setItem("jr-booked:" + t.dataset.book, t.checked ? "1" : "0");
      } catch (_) {}
      t.closest("li").classList.toggle("done", t.checked);
      if (t.checked) count("booked");
    } else if (t.matches("[data-form='name']")) {
      // no re-render: this fires on blur, often from a click on a button
      // that a render would replace mid-click
      plan.name = t.value.trim().slice(0, 60);
      save("rename", false);
      updateHeading();
    }
  });

  if (passed) {
    const note = document.getElementById("jr-passed");
    if (note) note.hidden = false;
  }
  // side by side: a stop on the path opens its pin on the map
  root.addEventListener("mouseover", (ev) => {
    if (!WIDE.matches) return;
    const li = ev.target.closest("[data-pin]");
    const m = li && markers[li.dataset.pin];
    if (m && !m.isPopupOpen()) m.openPopup();
  });

  root.classList.add("jr-live");
  render();
})();
