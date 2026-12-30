# BAZ 2.5.0/250 — Variant 2 brand redesign (Fred: major redesign, bump 2.5)
Muse first (code/UI/language). Antigravity builds AFTER this push. No APK built by Muse. No merge main. Keystore untouched.
Base: 624ca98 (Antigravity 2.0.6 app-version bump preserved; worker /app-version still points at last uploaded APK until Antigravity uploads 2.5.0 and bumps).

## Shipped (P0, final MD header wins)
- Brand Variant 2 everywhere: standalone bold B, gradient #0ABA7A -> #186BFF -> #FF5A2A, diagonal slice upper-right, thick white frozen 5-bar waveform (low/medium/tallest/medium-short/short), animate only existing bars (listening/thinking/speaking, reduced-motion off). No dot/hat/bubble. SVG primary/mono blan/mono nwa/lockup/favicon/splash in web/brand/, transparent PNGs regenerated (baz_icon/master/white/black, app icons, 48/32px), header mark + mic B + watermark replaced, Android adaptive icon (mipmap-anydpi-v26 + vector foreground) + splash drawable + palette colors (Nwa Vèt #041915, Vèt Dio, Ble, Wouj Zranj, Lò). Tagline: Baz ou, toujou la. Voice line unchanged: Pale ak Baz ou, m'ap tandew!
- Bon Bagay! signature: greeting variants + embed greeting + worker system-prompt lock. Ayibobo purged from shipped code (web/, cloudflare/, android-app/, corrections JSON, voice suite): grep = 0 hits. (Historical docs/ unchanged.)
- Truncation/Kontinye: Groq finish_reason=length and Gemini MAX_TOKENS now set truncated=true; display appends explicit Kontinye offer, suggestions=[Kontinye]. Never cut silently.
- Localized errors: window.__bazErr in chosen UI language (ht/fr/en/es/pt-BR), mic alert wired.
- Single-row actions: .msg-actions nowrap + horizontal scroll, no white-pill wrap.
- Preserved from 2.0.x (already shipped, not reverted): carousel home + weather/sports, Bagay Nèf/golden nugget, side panel/3-dot/settings, mic/STT noise/voiceprint/wake/resume, TTS numbers/foreign words, themes persist.
- Version 2.5.0/250 everywhere current: app.js APP_VERSION/CODE + diag, index.html cache-busters/badge/banner, worker CURRENT_APP_VERSION/CODE + notes, gradle versionCode/Name, build script VERSION_CODE/NAME/OUT_APK baz-v2.5.0-offline.apk. Bundled web assets list +8 brand files.

## Gates (all pass, pre-push checklist)
- Full Java compile (all 4 sources, android-35 + ORT 1.20 classes.jar, UTF-8): zero errors.
- Java vectors 226/226 leaks 0; Node 452/452; Python 226/226; Corpus 10/10; STT decrypt 6/6.
- aapt2 compile + link: OK (adaptive icon/splash/colors resolve; dump shows ic_launcher/baz_splash/baz_nwa_vet).
- node --check app.js/worker/widget; bash -n build script; JSON valid.
- Grep Ayibobo shipped = 0. Diff audited: no mass deletions.

## Antigravity handoff (only after Muse push)
1. Pull this head exactly, verify SHA matches Muse report. Do not redesign/retheme/relogo.
1b. PNG binaries cannot be pushed through Muse's GitHub connector (UTF-8 only, verified rejection). Run `python3 tools/render_brand_pngs.py` (Pillow) from repo root to regenerate all Variant 2 PNGs + launcher, commit them, THEN build. SVG/adaptive-vector assets are already pushed.
2. Build permanent-signed 2.5.0/250, install in-place over 2.0.6, verify signature continuity + diag app=2.5.0 native loaded=true.
3. Upload APK, bump Worker /app-version to 2.5.0/250, report version/code, head SHA, size, sha256, download link, ABI/.so count.
4. Build fails: exact error + log back to Muse, no silent code/branding changes.
5. Fred device-tests: Variant 2 logo launcher/header/mic/splash, Bon Bagay greeting + no Ayibobo, long answer Kontinye, numbers/English names, frosted attach, transcript preview, loud-house reading, wake separately.
