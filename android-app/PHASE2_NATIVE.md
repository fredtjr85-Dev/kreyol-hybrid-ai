# BAZ Phase 2 — Native offline Fatiman voice + Bugs 2–4

Root cause (device evidence): `APK=offline-embedded cached=8/8 loaded=false
wasm=true app=1.5.15` — model embedded, WebView WASM/dynamic-import path
never loaded sessions. Fix: no more WebView WASM patches; inference moved
to native `onnxruntime-android:1.20.0` (full package, MatMulNBits/contrib
ops for `flow_lm_main_kv_q4.onnx`; sherpa-onnx rejected — it targets
known ASR/TTS graphs, not this custom 4-model KV-cache flow graph).

## What changed
- `FatimanNativeEngine.java` — sequential session load (text_conditioner →
  flow head → mimi → 182 MB flow LM last), assets staged to app storage for
  mmap file paths, unigram tokenizer + UTF-8 byte fallback, voice-prefix KV,
  append-only KV loop, EOS>−4×3, one-step flow head, Mimi state manifest,
  PCM16 + AudioTrack, rate/pitch, `BAZ_TTS` logcat, no silent fallback.
- `FatimanNormalize.java` — native subset (hard-g, de zan kept two words,
  dezan/katran fused, +509 pairs, eka/edmi, currency); WebView still runs
  full JS `normalizeForOfflineTTS()` before the bridge.
- `BazTextToSpeechService.java` — real ht-HT system engine, 9 voices
  (female1–6/man1–3), native only, error logged not hidden.
- Bridge (shared contract, Handoff 1/2): JS →
  `NativeBridge.speak(text, voiceId, rate, pitch)`; native →
  `window.__bazNativeTtsEvent({id,type:started|finished|error,voiceId,error})`.
  `AndroidTTS.speakNative(...)` is the backward-compatible alias (same
  bridge instance registered under both names). Native present ⇒ native
  or a visible error: no WebView WASM, no silent fr-HT fallthrough.
  Defaults: Fanm 2 (`female2`), rate 0.95, pitch 0.90.
- Gate diag (Settings): `APK=offline-embedded | cached=8/8 | native
  loaded=true loading=false embedded=true voice=female2 | app=1.6.0`
  — version != 1.5.15, `native loaded=true` (no wasm field), voice label
  not fr-HT. All 3 or do not ship to Fred.
- Ownership: APK packaging/signing, model asset copying, Drive upload
  and the final build are Antigravity's, not Muse's. See
  `HANDOFF_TO_ANTIGRAVITY.md` + `FATIMAN_CONTRACT.md` at repo root.
  Muse did not build/sign/upload any APK.
- Bug 2: no city priming in prompt (asks instead); `location_coords`
  reverse-geocoded on `/api/chat`, `/api/chat/audio`, `/api/analyze`;
  native location permission + last-known + single-shot, persisted to
  SharedPreferences + `localStorage.baz_last_coords`.
- Bug 3: audio reply speaks via `speakBazText(data.tts_text)` when
  `audio_url` is null; AudioContext resumed after mic stop.
- Bug 4: native `SpeechRecognizer` "Hey Baz" + AudioFocus in MainActivity;
  JS wake code is UI toggle only when native bridge present.

## Build — ANTIGRAVITY runs this (instructions only; no Java/Gradle/Android SDK on the Muse VM, APK not built by Muse)
```bash
# Machine with JDK 17 + Android SDK 35 (ANDROID_HOME set), model bundle present:
ls Fatiman-TTS-v2-onnx/bundle.json
cd android-app && ./build_offline_apk.sh
# -> dist/baz-v1.6.0-offline.apk (versionCode 160), sha256 printed, v2+v3 signed
adb install -r ../dist/baz-v1.6.0-offline.apk
adb logcat -s BAZ_TTS BAZ_WAKE BAZ_LOC
# Gradle alternative: ./gradlew :app:assembleRelease (ORT dep in app/build.gradle.kts)
node --check ../web/app.js && node --check ../web/sdk/fatiman-onnx.js \
  && node --check ../cloudflare/src/index.js
```

## Acceptance — device proof still required (do not mark pass without it)
| Check | Status |
|---|---|
| Airplane-mode fresh APK speaks Kreyòl, diag native/loaded, no fr-HT label | PENDING device |
| ò/è, de zan, dezan, +509, eka/edmi, hard-g sentences | PENDING device (normalize rules in code) |
| Cold-start time-to-first-audio, peak RAM, repeat ×10 no OOM | PENDING device (logcat BAZ_TTS ms) |
| Voice switch male/female + rate/pitch audible | PENDING device |
| Location FL city text+voice; denied → asks, never guesses | PENDING device |
| Voice prompt → spoken reply with audio_url=null | Code done, PENDING device |
| "Hey Baz" 8/10 screen-on | PENDING device |
| node --check ×3 | PASS |
| Worker deploy + APK build/sha256 | NOT RUN (no JDK/SDK on VM; commands above) |

Known limits: Java not compiled on VM (no javac) — first build may surface
ORT Java API mismatches; KV tensors are copied per step (correct, RAM-heavy
on long text, max 260 frames); system-TTS rate folds into resample factor.
