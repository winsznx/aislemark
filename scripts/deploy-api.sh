#!/usr/bin/env bash
# Syncs the API to the VPS and restarts its one service. Touches only ~/aislemark and aislemark-api.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${AISLEMARK_HOST:-kordaen}"
cd "$ROOT"
(cd api && bun test)
rsync -az --exclude node_modules --exclude '*.db*' api shared data "$HOST:aislemark/app/"
ssh "$HOST" 'cd ~/aislemark/app/api && TMPDIR=$HOME/aislemark/tmp BUN_INSTALL_CACHE_DIR=$HOME/aislemark/cache ../../bin/bun install --production >/dev/null && sudo systemctl restart aislemark-api && sleep 2 && systemctl is-active aislemark-api && curl -s localhost:8801/health'
