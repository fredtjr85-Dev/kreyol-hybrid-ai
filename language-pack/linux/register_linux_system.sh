#!/usr/bin/env bash
# Register BAZ Haitian Creole (ht-HT) Language Pack system-wide (or user-wide if non-root) on Linux.
# Strategy for system apps: local_first_then_cloud (BAZ chatbot itself remains cloud_first).
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACK_ROOT="$(cd "$DIR/.." && pwd)"
REPO_ROOT="$(cd "$PACK_ROOT/.." && pwd)"

if [ "${EUID:-$(id -u)}" -eq 0 ]; then
  SHARE_DIR="/usr/local/share/baz-language-pack/ht-HT"
  BIN_DIR="/usr/local/bin"
  SPD_DIR="/etc/speech-dispatcher/modules"
else
  SHARE_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/baz-language-pack/ht-HT"
  BIN_DIR="$HOME/.local/bin"
  SPD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/speech-dispatcher/modules"
fi

echo "==> Installing shared pack to: $SHARE_DIR"
mkdir -p "$SHARE_DIR" "$BIN_DIR" "$SPD_DIR"
cp -r "$PACK_ROOT/core" "$SHARE_DIR/"
cp "$DIR/baz-ht-speechd.conf" "$SPD_DIR/baz-ht.conf"

# Universal local-first TTS command on PATH (used by Speech Dispatcher & any Linux app)
cat > "$BIN_DIR/baz-ht-tts" <<EOF
#!/usr/bin/env bash
# BAZ Haitian Creole TTS — local-first, then cloud fallback
set -euo pipefail
TEXT="\${*:-}"
if [ -z "\$TEXT" ] && [ ! -t 0 ]; then TEXT="\$(cat)"; fi
[ -z "\$TEXT" ] && exit 0

API_URL="\${BAZ_API_URL:-https://kreyol-hybrid-ai.fjtrealestate.workers.dev}"
PY="\${BAZ_PYTHON:-$REPO_ROOT/.venv/bin/python}"

# 1. Local MMS-TTS (if installed & cached locally)
if [ -x "\$PY" ] && "\$PY" -c "from transformers import VitsModel" >/dev/null 2>&1; then
  if BAZ_TTS_TEXT="\$TEXT" PYTHONPATH="$REPO_ROOT" "\$PY" - <<'PYEOF'
import os, subprocess, sys
from src.config import load_config
from src.tts import LocalCreoleTTS
cfg = load_config()
tts = LocalCreoleTTS(cfg)
path, _ = tts.synthesize(os.environ["BAZ_TTS_TEXT"])
for player in (["aplay", "-q", str(path)], ["paplay", str(path)], ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", str(path)]):
    if subprocess.call(["which", player[0]], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) == 0:
        subprocess.call(player)
        sys.exit(0)
sys.exit(0)
PYEOF
  then
    exit 0
  fi
fi

# 2. Local native espeak-ng fallback (ht voice if present, else fr)
if command -v espeak-ng >/dev/null 2>&1; then
  if espeak-ng --voices | awk '{print \$2}' | grep -q '^ht'; then
    exec espeak-ng -v ht "\$TEXT"
  else
    exec espeak-ng -v fr "\$TEXT"
  fi
fi

# 3. Cloud fallback (/api/tts)
if command -v curl >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then
  curl -sf -X POST "\$API_URL/api/tts" \
    -H "Content-Type: application/json" \
    -d "\$(python3 -c 'import json,sys; print(json.dumps({"text": sys.argv[1], "include_audio_base64": True}))' "\$TEXT")" \
  | python3 -c 'import base64,json,subprocess,sys,tempfile
d=json.load(sys.stdin); b=d.get("audio_base64")
if not b: sys.exit(1)
f=tempfile.NamedTemporaryFile(suffix=".wav", delete=False); f.write(base64.b64decode(b)); f.close()
subprocess.call(["aplay","-q",f.name])' && exit 0
fi

echo "baz-ht-tts: no local or cloud TTS backend available" >&2
exit 1
EOF
chmod +x "$BIN_DIR/baz-ht-tts"

# Universal local-first STT command on PATH
cat > "$BIN_DIR/baz-ht-stt" <<EOF
#!/usr/bin/env bash
# BAZ Haitian Creole STT — local-first, then cloud Groq Whisper fallback
set -euo pipefail
AUDIO="\${1:-}"
[ -f "\$AUDIO" ] || { echo "Usage: baz-ht-stt <audio.wav>" >&2; exit 2; }

API_URL="\${BAZ_API_URL:-https://kreyol-hybrid-ai.fjtrealestate.workers.dev}"
PY="\${BAZ_PYTHON:-$REPO_ROOT/.venv/bin/python}"

# 1. Local Whisper HT first
if [ -x "\$PY" ]; then
  if BAZ_AUDIO="\$AUDIO" PYTHONPATH="$REPO_ROOT" "\$PY" - <<'PYEOF'
import os
from src.config import load_config
from src.asr import LocalWhisperASR
cfg = load_config()
print(LocalWhisperASR(cfg).transcribe(os.environ["BAZ_AUDIO"]))
PYEOF
  then
    exit 0
  fi
fi

# 2. Cloud Groq Whisper fallback
curl -sf -X POST "\$API_URL/api/chat/audio" -F "file=@\$AUDIO" -F "mode=cloud_first" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin).get("user_text",""))'
EOF
chmod +x "$BIN_DIR/baz-ht-stt"

echo "==> Registered!"
echo "    Shared data:       $SHARE_DIR"
echo "    CLI commands:      $BIN_DIR/baz-ht-tts, $BIN_DIR/baz-ht-stt"
echo "    Speech Dispatcher: $SPD_DIR/baz-ht.conf"
echo "    Ensure $BIN_DIR is on PATH, then test: baz-ht-tts \"Wi, m la. Kisa w bezwen?\""
