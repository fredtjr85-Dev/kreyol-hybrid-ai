#!/usr/bin/env bash
# Validate and bundle the BAZ Haitian Creole (ht-HT) Language Pack for all 4 platforms.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> Validating JSON manifests..."
python3 -m json.tool language-pack/core/manifest.json >/dev/null
python3 -m json.tool language-pack/core/creole_lexicon.json >/dev/null

echo "==> Validating shell scripts..."
bash -n language-pack/linux/install_linux.sh

echo "==> Checking required platform files..."
for f in \
  language-pack/core/manifest.json \
  language-pack/core/creole_lexicon.json \
  language-pack/linux/requirements-linux.txt \
  language-pack/linux/install_linux.sh \
  language-pack/windows/requirements-windows.txt \
  language-pack/windows/install_windows.ps1 \
  language-pack/android/build.gradle.kts \
  language-pack/android/AndroidManifest.xml \
  language-pack/android/BazCreoleVoiceClient.kt \
  language-pack/ios/Package.swift \
  language-pack/ios/Info.plist.snippet \
  language-pack/ios/BazCreoleVoiceClient.swift \
  language-pack/README.md; do
  [ -f "$f" ] || { echo "MISSING: $f"; exit 1; }
done

mkdir -p dist
OUT="dist/baz-ht-language-pack-v1.0.0.tar.gz"
tar -czf "$OUT" -C "$ROOT" language-pack
echo "==> Built: $OUT ($(du -h "$OUT" | cut -f1))"
