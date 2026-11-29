#!/usr/bin/env bash
# psyconnect's Cloudflare AI Search instance (made by "Search for Agents").
#   scripts/ai_search.sh get      show the instance config
#   scripts/ai_search.sh plan-a   sitemap mode: sitemap-md.xml only, hourly sync
#   scripts/ai_search.sh plan-b   discover mode from sitemaps, index.md only
#   scripts/ai_search.sh rerank   turn on reranking (bge-reranker-base)
#   scripts/ai_search.sh set JSON merge any settings, e.g. '{"max_num_results":5}'
#   scripts/ai_search.sh restore FILE   put a saved config back
# Reads CF_ACCOUNT, CF_ZONE, CF_TOKEN from ~/.config/londo/cloudflare.env
# (token needs AI Search: Edit). Nothing secret lives in the repo.
#
# PATCH on this URL moves an instance between namespaces; settings change
# with PUT, which takes the whole config. So: GET, back it up, merge the
# change in, PUT it all back.
set -euo pipefail
source "${CF_ENV:-$HOME/.config/londo/cloudflare.env}"
: "${CF_ACCOUNT:?}" "${CF_ZONE:?}" "${CF_TOKEN:?}"
URL="https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/ai-search/namespaces/default/instances/search-for-agents-$CF_ZONE"
BACKUPS="$HOME/.config/londo/ai-search-backups"

call() {  # method, [json body]
  curl -sS -X "$1" "$URL" -H "Authorization: Bearer $CF_TOKEN" \
    -H "Content-Type: application/json" ${2:+--data "$2"}
}

put_merged() {  # json patch, deep-merged into the current config
  mkdir -p "$BACKUPS"
  backup="$BACKUPS/$(date +%Y%m%d-%H%M%S).json"
  call GET > "$backup"
  echo "current config saved to $backup" >&2
  body=$(python3 - "$backup" "$1" <<'EOF'
import json, sys
cur = json.load(open(sys.argv[1]))["result"]
# server-kept fields, not settings
for k in ("id", "created_at", "created_by", "modified_at", "modified_by",
          "last_activity", "status", "namespace", "engine_version"):
    cur.pop(k, None)
def merge(a, b):
    for k, v in b.items():
        a[k] = merge(a.get(k) or {}, v) if isinstance(v, dict) else v
    return a
def clean(v):  # the API returns nulls it won't take back
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items() if x is not None}
    return v
print(json.dumps(clean(merge(cur, json.loads(sys.argv[2])))))
EOF
)
  call PUT "$body" | python3 -m json.tool
}

case "${1:-get}" in
  get) call GET | python3 -m json.tool ;;
  plan-a)
    put_merged '{"sync_interval":3600,"source_params":{"web_crawler":{"parse_type":"sitemap","parse_options":{"specific_sitemaps":["https://psyconnect.london/sitemap-md.xml"]}}}}' ;;
  plan-b)
    put_merged '{"sync_interval":3600,"source_params":{"include_items":["https://psyconnect.london/**/index.md","https://psyconnect.london/llms-full.txt"],"web_crawler":{"parse_type":"discover","discover_options":{"source":"sitemaps","limit":10000,"depth":5}}}}' ;;
  rerank)
    put_merged '{"reranking":true,"reranking_model":"@cf/baai/bge-reranker-base"}' ;;
  set) put_merged "${2:?settings JSON}" ;;
  restore)
    body=$(python3 -c 'import json,sys; r=json.load(open(sys.argv[1]))["result"]; [r.pop(k,None) for k in ("id","created_at","created_by","modified_at","modified_by","last_activity","status","namespace","engine_version")]; print(json.dumps({k:v for k,v in r.items() if v is not None}))' "${2:?backup file}")
    call PUT "$body" | python3 -m json.tool ;;
  *) sed -n 2,11p "$0"; exit 1 ;;
esac
