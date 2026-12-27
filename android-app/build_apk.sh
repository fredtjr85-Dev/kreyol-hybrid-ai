#!/usr/bin/env bash
# Zero-download APK builder using official Android SDK tools (aapt2, javac, d8, zipalign, apksigner).
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/.." && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BT="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"

SRC="$DIR/app/src/main"
BUILD="$DIR/build-cli"
OUT_APK="$REPO_ROOT/dist/BAZ-android-v1.4.0.apk"

rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/obj" "$BUILD/dex" "$BUILD/res_zip" "$REPO_ROOT/dist"

echo "==> 1/6 Compiling resources (aapt2 compile)..."
"$BT/aapt2" compile --dir "$SRC/res" -o "$BUILD/res_zip/res.zip"

echo "==> 2/6 Linking resources & generating R.java (aapt2 link)..."
"$BT/aapt2" link \
  -I "$PLATFORM" \
  --manifest "$SRC/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code 15 \
  --version-name "1.4.0" \
  -o "$BUILD/unaligned.apk" \
  "$BUILD/res_zip/res.zip"

echo "==> 3/6 Compiling Java sources (javac)..."
find "$SRC/java" "$BUILD/gen" -name "*.java" > "$BUILD/sources.txt"
javac --release 11 -cp "$PLATFORM" -d "$BUILD/obj" @"$BUILD/sources.txt"

echo "==> 4/6 Converting bytecode to DEX (d8)..."
find "$BUILD/obj" -name "*.class" > "$BUILD/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$BUILD/dex" @"$BUILD/classes.txt"

echo "==> 5/6 Packaging classes.dex & aligning APK (zipalign)..."
cp "$BUILD/unaligned.apk" "$BUILD/with_dex.apk"
(cd "$BUILD/dex" && zip -q "$BUILD/with_dex.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$BUILD/with_dex.apk" "$BUILD/aligned.apk"

echo "==> 6/6 Signing APK (apksigner)..."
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

echo "==> Verifying signature..."
"$BT/apksigner" verify --verbose "$OUT_APK" | head -n 6
ls -lh "$OUT_APK"
