#!/usr/bin/env bash
# Compile and verify BAZ (Kreyòl Ayisyen Hybrid AI) for local offline execution.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PY="${PYTHON:-$ROOT/.venv/bin/python}"
if [ ! -x "$PY" ]; then
  PY="$(command -v python3)"
fi

echo "==> Using Python: $PY"
"$PY" -m compileall -q -f src tests scripts

echo "==> Checking core local runtime packages..."
"$PY" -c "
import importlib
for pkg in ('torch', 'transformers', 'llama_cpp', 'scipy', 'numpy', 'soundfile', 'fastapi', 'uvicorn', 'gradio'):
    m = importlib.import_module(pkg)
    print(f'  OK: {pkg} ({getattr(m, \"__version__\", \"installed\")})')
"

echo "==> Checking JS syntax..."
if command -v node >/dev/null 2>&1; then
  node --check web/app.js
  node --check web/sdk/kreyol-widget.js
  node --check cloudflare/src/index.js
  echo "  OK: JS syntax verified"
fi

echo "==> Running unit tests..."
"$PY" -m pytest -q

echo ""
echo "Build & verification complete!"
echo "Run locally with: $PY -m src.main"
