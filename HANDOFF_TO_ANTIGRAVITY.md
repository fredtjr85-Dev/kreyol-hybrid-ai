# HANDOFF TO ANTIGRAVITY — BAZ Phase 2 native Fatiman TTS

From: Muse (code author, Handoff 1/2). To: Antigravity (APK owner).
Zero-cost, no OAuth, no secrets printed. Leave `.firebaserc` and
`Fatiman-TTS-v2-onnx/` untracked alone.

## Ownership split (do not diverge)

- Muse owns: native inference code, `MainActivity` bridge, `web/app.js`
  speak path, Bug 2–4 code, Fatiman contract doc. Done on the branch below.
- **Antigravity owns: APK packaging/signing, model asset copying, Drive
  upload, final build.** Muse did **not** build, sign, or upload any APK.
  `android-app/build_offline_apk.sh` is delivered as build instructions
  for Antigravity to run; its changes in this pass are header/ownership
  notes plus a stricter all-9-voices presence check only.

## Branch / commit

- Repo: `fredtjr85-Dev/kreyol-hybrid-ai`
- Branch: `feat/baz-native-tts-phase2` (not direct main)
- Base head before this pass: `1dde53b872c1c6f7ce0ac0e043f6b740924a9193`
  (main was `fcd84d1`). This handoff is committed on top of 1dde53b on the
  same branch — build from the branch head (`git log -1` after pulling),
  not from 1dde53b alone.

## Changed files in this pass (on top of 1dde53b)

| File | Change |
|---|---|
| `android-app/.../MainActivity.java` | Same bridge instance registered as **`NativeBridge`** (contract) and `AndroidTTS` (backward compat); new 4-arg `speak(text,voiceId,rate,pitch)` delegating to `speakNative` alias; removed a duplicate `@Override` that would not compile; version fallbacks 1.6.0/160 |
| `android-app/.../FatimanNativeEngine.java` | `diag()` now `native loaded=<bool> loading=… embedded=… voice=female2` (gate format, no wasm field) |
| `web/app.js` | Calls `NativeBridge.speak(text,voiceId,rate,pitch)` (falls back to `AndroidTTS.speakNative` only if NativeBridge absent); native present ⇒ native or visible error, **no WASM / no silent fr-HT fallthrough**; diag `… \| native loaded=true … \| app=1.6.0` with 3 s re-poll until loaded; `APP_VERSION` 1.6.0 / code 160 |
| `web/sdk/fatiman-onnx.js` | Native detection prefers `NativeBridge`; header comment updated |
| `android-app/build_offline_apk.sh` | Ownership header (Antigravity builds); model check now requires all 9 voice files + `voices/voices.json` |
| `android-app/PHASE2_NATIVE.md` | Contract interface, gate diag, ownership |
| `FATIMAN_CONTRACT.md` | New: 4-model order, token_ids, tokenizer byte-fallback, 9 voices, rate/pitch, BAZ_TTS log spec |
| `HANDOFF_TO_ANTIGRAVITY.md` | This file |

Unchanged this pass: `cloudflare/src/index.js` (Bug 2 location fix already
in 1dde53b). Note: worker `/app-version` still advertises 1.5.0/150 and
`baz-v1.5.0.apk` — **Antigravity bumps that only after the 1.6.0 APK is
built and uploaded**, otherwise old installs get pointed at a missing file.
Until then the 1.6.0 APK simply sees no newer version (no banner), which
is safe.

## Pinned dependency + gradle diff

`android-app/app/build.gradle.kts` (already in 1dde53b, unchanged here):
versionCode 160, versionName `1.6.0`, and the pinned native runtime —
full package, not `-mobile`, because `flow_lm_main_kv_q4.onnx` needs
MatMulNBits/contrib ops the reduced build may strip:

```diff
+// Phase 2 native Fatiman inference. Full (not -mobile) package: the
+// flow_lm_main_kv_q4 graph needs MatMulNBits/contrib ops the reduced
+// mobile build may strip. Zero-cost, Maven Central.
+dependencies {
+    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")
+}
```

`build_offline_apk.sh` pins the same `ORT_VERSION="1.20.0"` AAR from Maven
Central (cached under `android-app/.ort-cache/`). Do not bump either pin
without re-running the Fred gate.

## Model files expected in APK assets (`assets/fatiman-onnx/`)

Source: `Fatiman-TTS-v2-onnx/` at repo root on Antigravity's machine
(untracked; Muse's snapshot has no model files, so **no sha256 values are
known to Muse** — hash them on the build machine, below).

| File | Size (approx., from code/docs — verify) |
|---|---|
| `flow_lm_main_kv_q4.onnx` | ~182 MB |
| `text_conditioner_int8.onnx` | part of ~232 MB total |
| `flow_lm_flow_int8.onnx` | part of ~232 MB total |
| `mimi_decoder_int8.onnx` | part of ~232 MB total |
| `bundle.json`, `tokenizer.json`, `bos_before_voice.f32` | small |
| `voices/voices.json` + `voices/female1.f32` … `female6.f32`, `voices/man1.f32` … `man3.f32` (9) | included in ~232 MB |
| `ort/` WASM assets | **must be excluded** (script deletes `*.wasm` + `ort/`) |

Hash + record before packaging, and attach the output to the build report:

```bash
cd Fatiman-TTS-v2-onnx
find . -type f ! -path './ort/*' -print0 | sort -z | xargs -0 sha256sum | tee ../fatiman-assets.sha256
du -sh . ; ls -lh *.onnx voices/
# after build, confirm what actually shipped:
unzip -l ../dist/baz-v1.6.0-offline.apk | grep 'assets/fatiman-onnx/'
sha256sum ../dist/baz-v1.6.0-offline.apk
```

## Build command (Antigravity, JDK 17 + Android SDK 35)

```bash
git fetch && git checkout feat/baz-native-tts-phase2 && git pull
ls Fatiman-TTS-v2-onnx/bundle.json        # model bundle present, untracked
cd android-app && ./build_offline_apk.sh  # -> dist/baz-v1.6.0-offline.apk
# Gradle alternative: ./gradlew :app:assembleRelease
adb install -r ../dist/baz-v1.6.0-offline.apk
adb logcat -s BAZ_TTS BAZ_WAKE BAZ_LOC
```

Signing note: the script generates a throwaway debug keystore
(`baz-debug.jks`, v2+v3). Release signing identity is Antigravity's call;
a differently-signed APK will not install over Fred's current one
(`adb install -r` fails on signature mismatch — uninstall loses app data).

## Expected diag + gate (all 3 or do not ship to Fred)

Settings diag after preload:

```
APK=offline-embedded | cached=8/8 | native loaded=true loading=false embedded=true voice=female2 | app=1.6.0
```

1. Version != 1.5.15 (1.6.0 / code 160). 2. Diag `native loaded=true`,
   no wasm field. 3. Voice label not fr-HT (native: `ht-HT native Fatiman
   female2 …` / `Vwa: Fatiman Natif Offline (female2)`).
Test sentence: `Bonjou, kijan ou ye? Li de zan depi m ap tann ou.`
Airplane mode, fresh install. Logcat must show per-model `session …`
lines then `native sessions loaded ms=…` under `BAZ_TTS`
(full log spec in `FATIMAN_CONTRACT.md`).

## Known risks

- **Java never compiled on Muse's VM** (no javac/JDK/Android SDK there).
  First Antigravity build may surface ORT Java API mismatches; fix on this
  branch, do not patch around them in the APK only. One compile blocker
  already found+fixed by inspection: duplicate `@Override` in MainActivity.
- MatMulNBits/contrib-op support in onnxruntime-android 1.20.0 CPU EP is
  **unproven until session creation succeeds on device** (see BLOCKED).
- KV tensors copied per step: correct but RAM-heavy on long text
  (260-frame cap); watch peak RAM / repeat x10 no-OOM on Fred's device.
- First launch stages ~232 MB assets to app storage (mmap paths): cold
  start + storage cost; diag shows `loading=true` until done.
- Rate/pitch are resample/playback-rate, not model-native prosody;
  system-TTS path folds rate into pitch factor.
- Web deploy sequencing: new `web/app.js` on an old APK still works
  (speakNative/system fallback retained when NativeBridge absent), but
  the gate diag/native path only exist in the 1.6.0 APK. Worker
  `/app-version` bump + APK upload are one Antigravity step (above).

## BLOCKED list — if MatMulNBits is unsupported natively

Symptoms: `BAZ_TTS native load FAILED …` at `flow_lm_main_kv_q4.onnx`
session creation (unknown/contrib op error), diag stuck
`native loaded=false … error=…`, speak returns `type=error` with reason.
That is a **ship blocker**: do not send Fred a build in this state, and do
not reintroduce WASM/fr-HT fallback to mask it. Options, in order:

1. Confirm the full (non-mobile) 1.20.0 AAR is what got packaged
   (`unzip -l` native `.so` libs; script already excludes WASM only).
2. Try a newer pinned onnxruntime-android with MatMulNBits CPU support
   (re-pin gradle + script together, re-run gate).
3. Re-export `flow_lm_main_kv_q4` without MatMulNBits: fp16/fp32 weights,
   or int8 `DynamicQuantizeLinear`/`MatMulInteger` graph — larger APK,
   same `token_ids`/KV contract, re-hash assets.
4. Custom ORT build including the `com.microsoft` contrib ops for
   arm64-v8a; last resort, split/replace the q4 linear layers.
Verify any re-export by desktop ORT session creation + one synthesis
before rebuilding the APK.

## Code-level acceptance (Muse, this pass)

| Check | Result |
|---|---|
| `node --check web/app.js` / `web/sdk/fatiman-onnx.js` / `cloudflare/src/index.js` | PASS |
| `bash -n android-app/build_offline_apk.sh` | PASS |
| JS calls `NativeBridge.speak(text,voiceId,rate,pitch)`; native started/finished/error(reason) | Code PASS (device PENDING) |
| `AndroidTTS.speakNative` backward-compat alias retained | Code PASS |
| Diag `native loaded=true … \| app=1.6.0`, no wasm field on native path | Code PASS (device PENDING) |
| Native present ⇒ no WASM / no silent fr-HT fallthrough | Code PASS |
| Java compile / APK build / signing / Drive | NOT RUN by Muse — Antigravity owns |
| Device gate (airplane mode, test sentence, voice/rate/pitch) | PENDING Fred |
