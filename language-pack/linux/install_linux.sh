#!/usr/bin/env bash
# BAZ Haitian Creole (ht-HT) Language Pack Installer — Linux
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
echo "==> BAZ Haitian Creole Language Pack (Linux)"
echo "    RAM: $(free -h 2>/dev/null | awk '/Mem:/ {print $2}' || echo unknown)"
echo "    CPUs: $(nproc 2>/dev/null || echo unknown)"
echo "    Disk free: $(df -h "$ROOT" | awk 'NR==2 {print $4}')"

if command -v apt-get >/dev/null 2>&1; then
  echo "==> Installing system audio dependencies (apt)..."
  sudo apt-get update -qq
  sudo apt-get install -y --no-install-recommends \
    ffmpeg libsndfile1 portaudio19-dev espeak-ng alsa-utils python3-venv python3-pip
elif command -v dnf >/dev/null 2>&1; then
  echo "==> Installing system audio dependencies (dnf)..."
  sudo dnf install -y ffmpeg libsndfile portaudio-devel espeak-ng alsa-utils python3-pip
elif command -v pacman >/dev/null 2>&1; then
  echo "==> Installing system audio dependencies (pacman)..."
  sudo pacman -Sy --noconfirm ffmpeg libsndfile portaudio espeak-ng alsa-utils python-pip
else
  echo "WARNING: Unsupported package manager. Install ffmpeg, libsndfile, portaudio, and espeak-ng manually."
fi

VENV_DIR="$ROOT/.venv"
if [ ! -d "$VENV_DIR" ]; then
  python3 -m venv "$VENV_DIR"
fi

echo "==> Installing Python packages..."
"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install -r "$DIR/requirements-linux.txt"

echo "==> Done! Strategy: cloud_first (Groq whisper-large-v3 + Gemini fallback)."
echo "    To pre-cache offline models (TTS + fast ASR + LLM), run:"
echo "      $VENV_DIR/bin/python $ROOT/scripts/download_models.py"
