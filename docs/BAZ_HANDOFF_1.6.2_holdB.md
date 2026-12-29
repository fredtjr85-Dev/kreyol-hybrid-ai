# BAZ 1.6.2/162 (reuse, no bump) — Kreyòl listening + normalizer + Hold-B
Branch feat/baz-native-tts-phase2, base 48ae1008. No merge. Permanent
keystore untouched (build_offline_apk.sh unchanged). Antigravity: build
permanent-signed in-place, compile Java vectors, Fred device gate.

## Phase 0 audit (proven in code at 48ae1008)
| Path | STT engine | Lang | Audio | Prompt | Transcript shown | To LLM | TTS |
|---|---|---|---|---|---|---|---|
| Hey Baz wake (APK) | Android SpeechRecognizer ht-HT, wake only; trailing text submitted as text | ht-HT forced | device | none | no (trailing only) | trailing, uncorrected | reply tts_text |
| Hey Baz wake (web) | webkitSpeechRecognition ht-HT->fr-FR->en-US fallback | rotating | device | none | no | trailing | reply |
| Mic tap / Konvèsasyon follow-up / Hands-free | getUserMedia PCM -> WAV -> POST /api/chat/audio -> Groq whisper-large-v3 | user lang (ht default), temp 0 | mono, NS/AGC/echo, device sample rate, VAD 1.8s/5.5s | HT_WHISPER_PROMPT (thin vocab) | user_text (refined, raw lost) | refined transcript | tts_text separate |
| Voice upload /api/chat/audio + /api/analyze audio | same Groq Whisper | same | file as-is | same | user_text/transcript | refined | tts_text |
Suspect confirmed: wake trailing = weak native ht-HT text path vs mic =
Groq path. Fix: wake = endpointing only (trailing corrected lexicon-side,
full turn re-listens via Groq when no trailing); mic/upload Groq ht forced.

## Fixes
- Worker: whisper prompt full BAZ vocab; language ht forced for ht/auto
  (never auto-detect/fr for Kreyòl), temp 0; deterministic correction
  (lexicon v1.0.0) before LLM-light refine; returns raw_transcript,
  corrected_transcript, display_text, tts_text, asr_language/model;
  BAZ_STT log raw->corrected. Natural-register system rules (mirror
  fr/en/es only when clear, mixed stays Kreyòl, one follow-up question).
- docs/KREYOL_STYLE_GUIDE.md + kreyol_lexicon.json v1.0.0 single source.
- Normalizer bugs 1-17: shared pre-fix layer in worker/JS-offline/python/
  native + kreyol_test_vectors.json (36 vectors). Tests:
  node tests/run_kreyol_vectors.mjs (72/72 js+worker incl idempotence),
  python3 tests/run_kreyol_vectors.py (36/36), corpus 8/8 simulated.
  Java: same vectors, compile harness needed (no javac in Muse VM).
  Confirm-with-Fred kept: display de zan vs tts dezan, mwens ka,
  +509 spoken form, ambiguous date order, year reading.
- Hold-B: chips + top Hey Baz pill removed; Paramèt toggles only
  (Konvèsasyon ON / Hands-free OFF defaults, separate keys unchanged);
  tap B one turn, hold B 600ms Hands-free toggle (haptic+chime, no tap
  fire), glow halo + Gemini bar Ap koute/Ap reflechi/BAZ ap pale.
- Mic state machine single owner JS (toggleMic/MicOwner) + native
  (generation, destroy/release recognizer, 400ms debounce, 800ms backoff,
  max 5 retries -> IDLE Kreyòl msg, BAZ_MIC logs, 350ms echo guard).
  Wake: chime -> glow/bar -> wake releases mic -> listening -> process.
- Version stays 1.6.2/162 everywhere (worker aligned 1.6.1->1.6.2).

## Fred gate
Corpus 8 + 5 free speech raw->corrected->response, hold B on/off, tap B,
Hey Baz x10 no mic flicker, airplane Teste vwa, diag single line,
latency speech-end->transcript->first TTS.
