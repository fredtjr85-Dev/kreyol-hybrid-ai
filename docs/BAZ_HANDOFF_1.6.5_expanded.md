# BAZ 1.6.5/165 — expanded ONE-MD (Muse code, Antigravity build)
Base: feat/baz-native-tts-phase2 @ 91afb438 (past 38589215). No merge main.
Keystore untouched; build_offline_apk.sh version strings + kreyol_calendar.json staging only.
Worker /app-version stays 1.6.4 until Antigravity uploads 1.6.5 APK, then bumps (prior pattern).

Shipped feasible zero-cost:
- Fluid adaptive: body[data-baz-content] news/research/weather/translation/music/morning/evening/chat, 250-350ms transitions, reduced-motion.
- Festive calendar: web/kreyol_calendar.json + repo-root copy v1.0.0, embedded fallback, banner/greeting/accent, solemn vs celebration tones, Paramèt disable + test-date picker. Fred approves entries.
- Trending/discovery: POST /api/discovery (existing free source chain, dedupe, reason per card, never fake), "Bagay nouvo pou ou" panel, dismiss/save/more-like-this, interests local only, offline fallback cards.
- Humor/games: blag pool + bon/pa bon rating, devinèt, Quiz Ayiti, konte, score persisted, offline.
- Homework: "Devwa mwen: ..." expands to step-by-step prompt (not answer-only), practice question per step.
- Plugins registry: 8 official plugins in Paramèt, permissions disclosed, enable/disable persisted, core/mic/TTS untouched. Third-party/model manager: NOT shipped (needs review/signing + license/benchmark gates).
- Translation clarification: senseCheck gibberish gate on submitText — "M pat byen tande, ou te vle di...?" instead of confident wrong answer. Google/Bing page translation: NOT shipped (needs official API/key terms decision).
- Expressive voice/SFX: emotion auto/manual (kontan/kalm/serye/eksite/konpasyon/reflechi/komik/solanel/nouvel/off), intensity slider, __bazExpressive rate/pitch per chunk; own WebAudio SFX (wake/listen/success/win/lose/notify), volume + mute. Native Fatiman emotion consumption: Antigravity/device gate.

Antigravity: build permanent-signed 1.6.5/165, install over 1.6.4, verify gates + assets/web/kreyol_calendar.json in APK, upload, bump /app-version.
Fred device: festive test dates Jan1/Oct17/May18, discovery cards dated/linked, blag/quiz/konte, devwa step-by-step, plugin disable hides discovery, gibberish clarification, emotion/SFX settings persist.
