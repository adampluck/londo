/* psyconnect journeys — short links for day plans.

   A journey lives entirely in its URL fragment (see journeys.js), which
   makes for long links. This Worker, routed on psyconnect.london/j/*,
   trades one for a short one:

     POST /j/        {"frag": "#d=2026-12-05&s=…"}  ->  {"url": "https://psyconnect.london/j/k3Fq9xa"}
     GET  /j/<id>    ->  302 to /journeys/<date>/#<the plan>&from=share

   The id is the first characters of the plan's SHA-256, so the same plan
   always gets the same link and nothing is stored twice. Same origin as
   the site, so no CORS; the rate limit and a strict format check keep it
   to journeys and nothing else. */

const ORIGIN = "https://psyconnect.london";
const MAX_FRAG = 3000;
// what journeys.js writes: d= first, then k=v pairs of encodeURIComponent
// output plus the ; and , that separate a stop's fields and the stops
const FRAG = /^#d=\d{4}-\d{2}-\d{2}(?:&[a-z]=[A-Za-z0-9%._~!*'();,-]*)*$/;
const ID = /^[A-Za-z0-9]{7,9}$/;
const KEEP_SECONDS = 400 * 24 * 3600; // a day plan is stale long before this
const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const rest = url.pathname.replace(/^\/j\/?/, "");

    if (request.method === "POST" && rest === "") return create(request, env, url);
    if (request.method === "GET" || request.method === "HEAD") return open(rest, env);
    return json({ error: "method" }, 405);
  },
};

async function create(request, env, url) {
  // only the site's own pages
  const origin = request.headers.get("Origin");
  if (origin && origin !== ORIGIN && origin !== url.origin) return json({ error: "origin" }, 403);

  if (env.JOURNEY_RL) {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.JOURNEY_RL.limit({ key: ip });
    if (!success) return json({ error: "slow down" }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return json({ error: "body" }, 400);
  }
  // the recipient marker is added on the way out, never stored
  const frag = String((body && body.frag) || "").replace(/&from=share$/, "");
  if (frag.length > MAX_FRAG || !FRAG.test(frag)) return json({ error: "format" }, 400);

  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(frag)));
  // 7 characters first; a longer one only if that is taken by another plan
  for (const len of [7, 8, 9]) {
    const id = base62(hash, len);
    const have = await env.JOURNEYS.get(id);
    if (have === frag) return json({ url: `${ORIGIN}/j/${id}`, id });
    if (have === null) {
      await env.JOURNEYS.put(id, frag, { expirationTtl: KEEP_SECONDS });
      return json({ url: `${ORIGIN}/j/${id}`, id });
    }
  }
  return json({ error: "collision" }, 500);
}

async function open(id, env) {
  if (!ID.test(id)) return redirect(`${ORIGIN}/journeys/`);
  const frag = await env.JOURNEYS.get(id);
  if (!frag) return redirect(`${ORIGIN}/journeys/?gone=1`);
  const day = frag.slice(3, 13);
  return redirect(`${ORIGIN}/journeys/${day}/${frag}&from=share`);
}

function base62(bytes, len) {
  let n = 0n;
  for (const b of bytes.slice(0, 12)) n = (n << 8n) | BigInt(b);
  let out = "";
  while (out.length < len) {
    out += B62[Number(n % 62n)];
    n /= 62n;
  }
  return out;
}

function redirect(to) {
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store" } });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
