# BAZ 1.6.9/169 — TTS+STT capability upgrade (Muse -> Antigravity)
Base acde90ac. No merge main, keystore untouched, worker /app-version is 1.6.8 (Antigravity c1e4d804); bump to 1.6.9 only after APK upload.

Shipped: user pronunciation lexicon (Paramèt, on-device, tts_text only),
STT stage timings + confidence visible in Paramèt, low-confidence (<45%)
clarification instead of confident wrong answer, Teste vwa A/B sentence.
Preserved: native Fatiman offline primary, on-device ht STT partials,
numbers/crash/offline/Teste vwa dynamic, Nouvèl sou Ayiti.

## Model evaluation (ranked, no base bloat, Fred gate before any pack)
| Option | Role | Size | Licence | Verdict |
|---|---|---|---|---|
| Android on-device ht-HT recognizer (current) | STT draft | 0 (system) | system | Keep primary; weak/absent on some devices |
| Sherpa-ONNX + Whisper tiny/base quantized | Offline STT pack | ~40-150MB pack | MIT/Apache (verify per model) | Rank 1 pack candidate; benchmark Kreyòl corpus first |
| Vosk small | Offline STT | ~50MB | Apache-2.0 | No ht model known; skip unless ht exists |
| Fatiman TTS (current native) | TTS | in APK | per contract | Keep primary offline |
| Piper voices | TTS pack | ~60MB/voice | MIT (voice licences vary) | No proven ht voice; A/B only if ht voice found |
| NLLB-200 distilled | Translation pack | ~600MB+ | CC-BY-NC (non-commercial!) | Do not ship commercial; evaluate only |
No model replaces proven path without size/licence/accuracy gate + Fred A/B.

Antigravity: build permanent-signed 1.6.9/169, install over 1.6.8, verify
diag app=1.6.9 native loaded=true, lexicon add->speak, low-conf clarify,
timings in Paramèt, airplane Teste vwa, upload, bump /app-version.

## Voice suite review (Fred upload)
tools/kreyol_voice_suite.py reviewed statically, kept as reference, not run
in app. Ported: STT phonetic fixes (sak pase, paske, konsa, anpil, timoun,
granmoun, mezami, monchè, machè, enben, ayibobo, pwoblèm, jamè, kòman ou ye)
+ expressive interjections in tts_text. Rejected: single-letter accent
restoration, m'ap display style, single-token ITN, WAV mastering.
