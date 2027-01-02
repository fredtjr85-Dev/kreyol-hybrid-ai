#!/usr/bin/env bash
# OWNERSHIP (Handoff 1/2): APK packaging/signing, model asset copying,
# Drive upload and the final build belong to ANTIGRAVITY, not Muse.
# This script is delivered as build instructions for Antigravity to run
# on its machine; Muse did not build/sign/upload any APK from it.
# Builds the full offline BAZ Android APK: Fatiman-TTS-v2-onnx (9 voices)
# in assets/fatiman-onnx/ + NATIVE onnxruntime-android (Phase 2).
# No WebView WASM: ort/ web assets are excluded from the APK.
# Zero-cost: ORT AAR from Maven Central, cached under android-app/.ort-cache/.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/.." && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BT="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"
ORT_VERSION="1.20.0"
ORT_CACHE="$DIR/.ort-cache"
ORT_AAR="$ORT_CACHE/onnxruntime-android-$ORT_VERSION.aar"
ORT_URL="https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/$ORT_VERSION/onnxruntime-android-$ORT_VERSION.aar"
# Single source: repo-root version.json (build-injected into staged web)
VERSION_JSON="$REPO_ROOT/version.json"
BAZ_VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$VERSION_JSON" | head -1)"
VERSION_CODE="$(sed -n 's/.*"code"[[:space:]]*:[[:space:]]*\([0-9]*\).*/\1/p' "$VERSION_JSON" | head -1)"
[ -n "$BAZ_VERSION" ] && [ -n "$VERSION_CODE" ] || { echo "ERROR: cannot parse $VERSION_JSON"; exit 1; }
SHORT_SHA="$(git -C "$REPO_ROOT" rev-parse --short=7 HEAD 2>/dev/null || echo dev)"
VERSION_NAME="$BAZ_VERSION-offline"

MODEL_DIR="$REPO_ROOT/Fatiman-TTS-v2-onnx"
if [ ! -f "$MODEL_DIR/bundle.json" ]; then
  echo "ERROR: $MODEL_DIR/bundle.json not found. Download jsbeaudry/Fatiman-TTS-v2-onnx first."
  exit 1
fi
for f in text_conditioner_int8.onnx flow_lm_flow_int8.onnx mimi_decoder_int8.onnx \
         flow_lm_main_kv_q4.onnx tokenizer.json bos_before_voice.f32 voices/voices.json \
         voices/female1.f32 voices/female2.f32 voices/female3.f32 voices/female4.f32 \
         voices/female5.f32 voices/female6.f32 \
         voices/man1.f32 voices/man2.f32 voices/man3.f32; do
  [ -f "$MODEL_DIR/$f" ] || { echo "ERROR: missing $MODEL_DIR/$f"; exit 1; }
done

SRC="$DIR/app/src/main"
BUILD="$DIR/build-cli-offline"
ASSETS_TMP="$BUILD/assets"
OUT_APK="$REPO_ROOT/dist/baz-v$BAZ_VERSION-$SHORT_SHA-offline.apk"

echo "==> 0/8 Fetching onnxruntime-android $ORT_VERSION AAR (Maven Central, cached)..."
mkdir -p "$ORT_CACHE"
if [ ! -f "$ORT_AAR" ]; then
  curl -fL "$ORT_URL" -o "$ORT_AAR.tmp" && mv "$ORT_AAR.tmp" "$ORT_AAR"
fi
rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/obj" "$BUILD/dex" "$BUILD/res_zip" "$ASSETS_TMP/fatiman-onnx" \
         "$BUILD/ort" "$REPO_ROOT/dist"
(cd "$BUILD/ort" && unzip -qo "$ORT_AAR")
[ -f "$BUILD/ort/classes.jar" ] || { echo "ERROR: classes.jar missing in ORT AAR"; exit 1; }
ls "$BUILD/ort/jni"

echo "==> 1/8 Staging Fatiman-TTS-v2-onnx assets (excluding WebView ort/ WASM)..."
cp -r "$MODEL_DIR"/* "$ASSETS_TMP/fatiman-onnx/"
rm -rf "$ASSETS_TMP/fatiman-onnx/ort"
find "$ASSETS_TMP" -name "*.wasm" -delete

echo "==> 1b/8 Staging bundled offline web UI into assets/web (Phase 2.1 D)..."
# Exact staging list (Antigravity): keep in sync with MainActivity offline map.
WEB_ASSETS=(
  "index.html" "embed.html" "app.js" "styles.css" "kreyol_calendar.json" "baz_connectors.json"
  "sdk/kreyol-stt.js" "sdk/fatiman-onnx.js" "sdk/kreyol-widget.js" "sdk/export-connectors.js" "sdk/baz-media-hooks.js" "sdk/baz-stream-tts.js" "sdk/baz-workspace.js" "sdk/baz-device-bridge.js"
  "brand/brand-tokens.json" "brand/favicon.svg" "brand/splash.svg"
  "brand/logo/baz_variant2.svg" "brand/logo/baz_mono_blan.svg" "brand/logo/baz_mono_nwa.svg" "brand/logo/baz_lockup.svg"
  "brand/app-icon/baz_icon_48.png" "brand/app-icon/baz_icon_32.png"
  "brand/app-icon/baz_app_icon_navy.png" "brand/app-icon/baz_app_icon_light.png"
  "brand/logo/baz_black.png" "brand/logo/baz_icon.png"
  "brand/logo/baz_master.png" "brand/logo/baz_white.png"
  "brand/animation/baz_waveform_active_light.gif"
  "brand/animation/baz_waveform_active_navy.gif"
  "brand/animation/baz_waveform_active_transparent.gif"
  "brand/animation/baz_waveform_thinking_light.gif"
  "brand/animation/baz_waveform_thinking_navy.gif"
  "brand/animation/baz_waveform_thinking_transparent.gif"
)
for f in "${WEB_ASSETS[@]}"; do
  [ -f "$REPO_ROOT/web/$f" ] || { echo "ERROR: missing web asset web/$f"; exit 1; }
  mkdir -p "$ASSETS_TMP/web/$(dirname "$f")"
  cp "$REPO_ROOT/web/$f" "$ASSETS_TMP/web/$f"
done
echo "bundled web assets: ${#WEB_ASSETS[@]} files"
# Inject single-source version into staged web, then GATE: any stale
# version-bearing string != current fails the build (2.5.3-in-2.5.6 incident).
find "$ASSETS_TMP/web" -type f \( -name "*.html" -o -name "*.js" -o -name "*.css" \) -exec sed -i "s/__BAZ_VERSION_CODE__/$VERSION_CODE/g; s/__BAZ_VERSION__/$BAZ_VERSION/g; s/__BAZ_BUILD_SHA__/$SHORT_SHA/g" {} +
if grep -rnE "__BAZ_(VERSION|BUILD_SHA)" "$ASSETS_TMP/web" --include="*.html" --include="*.js" --include="*.css" >/dev/null 2>&1; then
  echo "ERROR: uninjected version/sha token in staged web assets:"
  grep -rnE "__BAZ_(VERSION|BUILD_SHA)" "$ASSETS_TMP/web" --include="*.html" --include="*.js" --include="*.css"
  exit 1
fi
STALE="$(grep -rhoE '(app=|\?v=|BAZ v|>BAZ |VERSION[^=]*= ?"|APP_VER[^;]*")2\.[0-9]+\.[0-9]+' "$ASSETS_TMP/web" --include="*.html" --include="*.js" --include="*.css" | grep -oE '2\.[0-9]+\.[0-9]+' | sort -u | grep -vx "$BAZ_VERSION" || true)"
if [ -n "$STALE" ]; then
  echo "ERROR: stale version(s) in staged web assets (current $BAZ_VERSION): $STALE"
  grep -rnE "(app=|\?v=|BAZ v|>BAZ |VERSION[^=]*= ?\")($STALE)" "$ASSETS_TMP/web" --include="*.html" --include="*.js" --include="*.css" | head -20
  exit 1
fi
echo "version gate OK: staged web = $BAZ_VERSION/$VERSION_CODE ($SHORT_SHA)"

echo "==> 2/8 Compiling resources (aapt2 compile)..."
"$BT/aapt2" compile --dir "$SRC/res" -o "$BUILD/res_zip/res.zip"

echo "==> 3/8 Linking resources & embedding ONNX assets uncompressed (aapt2 link)..."
"$BT/aapt2" link \
  -I "$PLATFORM" \
  --manifest "$SRC/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  -A "$ASSETS_TMP" \
  -0 onnx -0 f32 \
  -o "$BUILD/unaligned.apk" \
  "$BUILD/res_zip/res.zip"

echo "==> 4/8 Compiling Java sources against android.jar + ORT classes.jar..."
find "$SRC/java" "$BUILD/gen" -name "*.java" > "$BUILD/sources.txt"
javac --release 11 -cp "$PLATFORM:$BUILD/ort/classes.jar" -d "$BUILD/obj" @"$BUILD/sources.txt"

echo "==> 5/8 Converting bytecode to DEX (d8, incl. ORT classes.jar)..."
find "$BUILD/obj" -name "*.class" > "$BUILD/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$BUILD/dex" @"$BUILD/classes.txt" "$BUILD/ort/classes.jar"

echo "==> 6/8 Packaging classes*.dex + ORT native libs, aligning..."
cp "$BUILD/unaligned.apk" "$BUILD/with_dex.apk"
(cd "$BUILD/dex" && zip -q "$BUILD/with_dex.apk" classes*.dex)
# Native libs stored uncompressed so the loader can mmap/extract them.
mkdir -p "$BUILD/lib"
# 1.6.8 lean: ship arm64 + armeabi-v7a only. x86/x86_64 ORT libs are
# emulator-only dead weight (~tens of MB) on real Haiti/dyaspora phones.
for abi in arm64-v8a armeabi-v7a; do
  if [ -d "$BUILD/ort/jni/$abi" ]; then
    mkdir -p "$BUILD/lib/$abi"
    cp "$BUILD/ort/jni/$abi"/*.so "$BUILD/lib/$abi/"
  fi
done
(cd "$BUILD" && zip -q -0 -r "$BUILD/with_dex.apk" lib)
"$BT/zipalign" -f -p 4 "$BUILD/with_dex.apk" "$BUILD/aligned.apk"

echo "==> 7/8 Signing APK v2+v3 with permanent release keystore (apksigner)..."
SIGN_ENV="${BAZ_SIGN_ENV:-$HOME/.baz-signing/keystore.env}"
if [ -f "$SIGN_ENV" ]; then
  # shellcheck source=/dev/null
  source "$SIGN_ENV"
fi
KEYSTORE="${BAZ_KEYSTORE:-$HOME/.baz-signing/baz-release.jks}"
KEY_ALIAS="${BAZ_KEY_ALIAS:-bazrelease}"
STORE_PASS="${BAZ_STORE_PASS:-}"
KEY_PASS="${BAZ_KEY_PASS:-$STORE_PASS}"
if [ ! -f "$KEYSTORE" ] || [ -z "$STORE_PASS" ]; then
  echo "ERROR: Permanent release keystore or credentials missing ($KEYSTORE / $SIGN_ENV)."
  echo "Refusing to generate a throwaway keystore that would break future in-place upgrades."
  exit 1
fi
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-pass "pass:$STORE_PASS" \
  --ks-key-alias "$KEY_ALIAS" --key-pass "pass:$KEY_PASS" \
  --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true \
  --out "$OUT_APK" "$BUILD/aligned.apk"

echo "==> 8/8 Verifying signature, native libs & embedded model..."
"$BT/apksigner" verify --verbose "$OUT_APK" | head -n 8
unzip -l "$OUT_APK" | grep -E "lib/.*\.so|assets/fatiman-onnx/(bundle|flow_lm_main)|assets/web/(index.html|app.js|styles.css)" | head -n 25
ls -lh "$OUT_APK"
APK_SHA256="$(sha256sum "$OUT_APK" | awk '{print $1}')"
echo "=== BAZ BUILD MANIFEST ==="
echo "APK_FILE=$(basename "$OUT_APK")"
echo "APK_PATH=$OUT_APK"
echo "VERSION_NAME=$VERSION_NAME"
echo "VERSION_CODE=$VERSION_CODE"
echo "GIT_SHA=$SHORT_SHA"
echo "SHA256=$APK_SHA256"
echo "Install + device test:"
echo "  adb install -r $OUT_APK"
echo "  adb logcat -s BAZ_TTS BAZ_WAKE BAZ_LOC"
