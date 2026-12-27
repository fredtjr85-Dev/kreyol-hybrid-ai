#!/usr/bin/env bash
# Zero-cost launcher: runs Fatiman-TTS-v2 locally and exposes it over HTTPS via Cloudflare Quick Tunnel.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${FATIMAN_PORT:-8000}"
PY="${FATIMAN_PYTHON:-python3}"

if [ -x "$SCRIPT_DIR/../.venv/bin/python" ]; then
  PY="$SCRIPT_DIR/../.venv/bin/python"
fi

echo "==> Starting Fatiman-TTS-v2 server on http://127.0.0.1:${PORT} ..."
(cd "$SCRIPT_DIR" && exec "$PY" -m uvicorn fatiman_server:app --host 127.0.0.1 --port "$PORT") &
SERVER_PID=$!

trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT

echo "==> Waiting for /health ..."
for _ in $(seq 1 90); do
  if curl -sf "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    echo "==> Fatiman-TTS-v2 is ready!"
    break
  fi
  sleep 2
done

if command -v cloudflared >/dev/null 2>&1; then
  echo "==> Starting free Cloudflare Quick Tunnel (copy the https://*.trycloudflare.com URL into BAZ Settings)..."
  cloudflared tunnel --url "http://127.0.0.1:${PORT}" --no-autoupdate
else
  echo "INFO: 'cloudflared' not installed. Local server is live at http://127.0.0.1:${PORT}"
  echo "Install cloudflared from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
  wait "$SERVER_PID"
fi
