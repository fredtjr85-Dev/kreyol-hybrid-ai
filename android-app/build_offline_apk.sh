#!/usr/bin/env bash
# Builds the full offline BAZ Android APK with Fatiman-TTS-v2-onnx (9 voices)
# and ONNX Runtime Web WASM assets embedded directly inside assets/fatiman-onnx/.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/.." && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BT="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"

MODEL_DIR="$REPO_ROOT/Fatiman-TTS-v2-onnx"
if [ ! -f "$MODEL_DIR/bundle.json" ]; then
  echo "ERROR: $MODEL_DIR/bundle.json not found. Download jsbeaudry/Fatiman-TTS-v2-onnx first."
  exit 1
fi

SRC="$DIR/app/src/main"
BUILD="$DIR/build-cli-offline"
ASSETS_TMP="$BUILD/assets"
OUT_APK="$REPO_ROOT/dist/baz-v1.5.0-offline.apk"

rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/obj" "$BUILD/dex" "$BUILD/res_zip" "$ASSETS_TMP/fatiman-onnx" "$REPO_ROOT/dist"

echo "==> 1/7 Staging Fatiman-TTS-v2-onnx + ORT Web assets..."
cp -r "$MODEL_DIR"/* "$ASSETS_TMP/fatiman-onnx/"

echo "==> 2/7 Compiling resources (aapt2 compile)..."
"$BT/aapt2" compile --dir "$SRC/res" -o "$BUILD/res_zip/res.zip"

echo "==> 3/7 Linking resources & embedding ONNX assets uncompressed (aapt2 link)..."
"$BT/aapt2" link \
  -I "$PLATFORM" \
  --manifest "$SRC/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code 150 \
  --version-name "1.5.0-offline" \
  -A "$ASSETS_TMP" \
  -0 onnx -0 f32 -0 wasm \
  -o "$BUILD/unaligned.apk" \
  "$BUILD/res_zip/res.zip"

echo "==> 4/7 Compiling Java sources (javac)..."
find "$SRC/java" "$BUILD/gen" -name "*.java" > "$BUILD/sources.txt"
javac --release 11 -cp "$PLATFORM" -d "$BUILD/obj" @"$BUILD/sources.txt"

echo "==> 5/7 Converting bytecode to DEX (d8)..."
find "$BUILD/obj" -name "*.class" > "$BUILD/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$BUILD/dex" @"$BUILD/classes.txt"

echo "==> 6/7 Packaging classes.dex & aligning APK (zipalign)..."
cp "$BUILD/unaligned.apk" "$BUILD/with_dex.apk"
(cd "$BUILD/dex" && zip -q "$BUILD/with_dex.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$BUILD/with_dex.apk" "$BUILD/aligned.apk"

echo "==> 7/7 Signing APK (apksigner)..."
KEYSTORE="$BUILD/baz-debug.jks"
keytool -genkeypair -v \
  -keystore "$KEYSTORE" \
  -alias bazdebug \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass android -keypass android \
  -dname "CN=BAZ,OU=Mobile,O=BAZ,L=Port-au-Prince,S=Ouest,C=HT" >/dev/null 2>&1

"$BT/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --ks-key-alias bazdebug \
  --key-pass pass:android \
  --out "$OUT_APK" \
  "$BUILD/aligned.apk"

echo "==> Verifying signature & embedded model..."
"$BT/apksigner" verify --verbose "$OUT_APK" | head -n 6
unzip -l "$OUT_APK" | grep "assets/fatiman-onnx/" | head -n 25
ls -lh "$OUT_APK"
