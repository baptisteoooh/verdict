#!/usr/bin/env bash
# Copy the app's environment variables from app/.env.local to the linked Vercel project
# (production and preview). Values go straight from the file to Vercel; nothing is printed.
# Run from the repo root, after `vercel link` there:  bash scripts/vercel-env.sh
set -euo pipefail
cd "$(dirname "$0")/../app"
[ -f .env.local ] || { echo "app/.env.local not found"; exit 1; }
[ -f ../.vercel/project.json ] || { echo "Run 'vercel link' at the repo root first"; exit 1; }

KEYS="RPC_URL FUNDER_SECRET_KEY ATTESTER_SECRET_KEY WORLD_ID_MOCK NEXT_PUBLIC_WORLD_APP_ID NEXT_PUBLIC_WORLD_ACTION WORLD_RP_ID WORLD_RP_SIGNING_KEY"
for k in $KEYS; do
  v=$(grep -E "^${k}=" .env.local | head -1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//') || true
  if [ -z "${v:-}" ]; then echo "skip  $k (not in .env.local)"; continue; fi
  # secrets stay write-only in Vercel; the public World ID ids and the mock flag are plain config
  case "$k" in NEXT_PUBLIC_*|WORLD_ID_MOCK) kind=--no-sensitive ;; *) kind=--sensitive ;; esac
  (cd .. && printf '%s' "$v" | vercel env add "$k" -e production,preview --force --yes "$kind" >/dev/null 2>&1) \
    && echo "set   $k" || echo "FAIL  $k"
done
