# psyconnect-journeys

Short links for journeys (day plans). A plan lives in its URL fragment,
which makes long links; this Worker swaps one for
`https://psyconnect.london/j/<id>` and redirects back.

- `POST /j/` with `{"frag": "#d=…&s=…"}` returns `{"url": …}`. The id is
  taken from the plan's SHA-256, so the same plan always gets the same
  link. Strict format check, 20 per minute per IP.
- `GET /j/<id>` redirects (302) to `/journeys/<date>/#<plan>&from=share`.
  An unknown id goes to `/journeys/`.

Routed on the psyconnect.london zone, so it shares the site's origin (no
CORS). No secrets. Deployed by hand, like the other Workers.

## Deploy (once)

```sh
cd workers/journeys
npx wrangler kv namespace create JOURNEYS   # paste the id into wrangler.toml
npx wrangler deploy
```

Until it's deployed, journeys.js falls back to the long link.

## Check

```sh
curl -s -X POST https://psyconnect.london/j/ -H 'Content-Type: application/json' \
  -d '{"frag":"#d=2026-12-05&s=e543ec7b"}'
curl -sI https://psyconnect.london/j/<id> | grep -i location
```
