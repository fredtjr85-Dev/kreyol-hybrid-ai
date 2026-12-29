# BAZ 1.6.8/168 — STT speed: on-device-first hybrid (Muse -> Antigravity)
Base acd01b4 (1.6.7 numbers/crash/Teste vwa preserved). No merge main. Keystore untouched.
Root cause: full PCM record, VAD 1800ms, WAV at device rate (48k=3x bytes),
worker serial Whisper large-v3 -> LLM refine every ht turn -> LLM chat.
No partials, no timeouts -> minutes/hang. Native ht recognizer was wake-only.
Changed: MainActivity NativeBridge.start/stop/cancelNativeStt, on-device
preferred API31+, ht-HT partials, silence 800ms, __bazSttEvent, wake releases
mic, partial-on-error draft. web/app.js native-first, partials in composer,
final->submitText immediately, 15s watchdog, __bazSttTimings last20 +
BAZ_STT_TIMING, fallback VAD 800ms + 16kHz downsample + 20s upload timeout.
Worker: whisper-large-v3-turbo default, 12s/4s timeouts, refine skipped
<=80 chars, stt_timings in response. Version 1.6.8/168; /app-version bump
only after Antigravity uploads APK.
Targets device gate: partial <500ms, final <1.5s on-device, first text <2s,
first voice <3s online/<1.5s offline, airplane transcribes, 20 turns no hang.
Honest limit: no Whisper-tiny/sherpa pack embedded (size/license/benchmark
gate); Android on-device ht is lean pack; server refine never blocks draft.
Antigravity: permanent-signed 1.6.8 from Muse head over 1.6.7, diag
app=1.6.8 native loaded=true, logcat BAZ_STT BAZ_MIC, upload, bump app-version.
Fred: tap B words appear, answer seconds, airplane, 20 turns, Teste vwa.
