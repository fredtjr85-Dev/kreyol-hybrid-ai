# BAZ 2.5.4/254 — Handoff to Muse (Mockups 01–12 UI + Real-Time Voice + Diaspora Dialect Engine)

- **Branch:** `feat/baz-mockups-exact-ui` (branched off `f28797f`, **do NOT merge to `main`**)
- **Prior Muse branch:** `feat/baz-native-tts-phase2` remains untouched at `f28797f`
- **APK:** `dist/baz-v2.5.4-offline.apk` (`versionCode=254`, `versionName=2.5.4-offline`, permanent-signed cert SHA-256 `9de0782b2e5fcb8c38d0a62c062fc9d6dae7ec31f7ee9f7819f3e734930768bf`, installs **in-place** over `2.5.3` / `2.5.1` / `2.0.6`)
- **Live Worker:** `https://kreyol-hybrid-ai.fjtrealestate.workers.dev`

## What Antigravity Shipped on `feat/baz-mockups-exact-ui`
1. **`6c27b82` — High-Fidelity Mockups 01–12 UI Layer (`web/styles.css`, `web/app.js`):**
   - Replaced stub `baz253` CSS with deep emerald `#041915` glassmorphic UI + layered blue/orange/teal radial glows (all 3 themes: `Nwa Vèt`, `Lavann Klè`, `Vè Lannwit`).
   - Integrated glass **bottom dock** (`.baz253-nav`) pinned cleanly to bottom safe-area with line SVG icons — **zero overlap** with `.composer-wrap`.
   - Upgraded views: `Rechèch` (`Chat · Rechèch · Tach` segmented bar + icon search + color-coded visual cards), `Bagay Nèf`, `Aprann` quiz + score pill, `Bon Bagay!` setup, editorial `Atik` reader, grouped left side panel items, 3-column desktop right rail (`>=1024px`).
2. **`0f849cd` — Dynamic Carousel, Graphical Weather, Sports Scoreboard, Floating Play/Pause:**
   - **Floating top-right Play/Pause pill (`#baz-float-pp`)** — visible **only** while speaking/paused, hides when idle.
   - **Auto-flowing news/trending marquee (`loadDynCarousel`)** wired to `/api/discovery` (pauses on hover/touch, `prefers-reduced-motion` safe).
   - **Graphical Weather card (`loadWeatherCard`)** wired to `/api/weather` (Open-Meteo, SVG sun/cloud/rain/storm icons, `°C`/`°F` toggle, H/L, feels-like/humidity/wind, 4-day range bars).
   - **Sports scoreboard (`loadSportsCards`)** wired to `/api/sports` (ESPN public JSON).
   - Clean Gemini/ChatGPT editorial prose styles for `.msg-assistant`.
3. **`f96f44f` — Real-Time Online Voice Streaming (zero-cost):**
   - Switched `ASR_CLOUD_MODEL` in `cloudflare/wrangler.jsonc` from `whisper-large-v3` → **`whisper-large-v3-turbo`**.
   - Added Worker routes: `POST /api/transcribe`, `POST /api/translate` (verified `250 ms`), and **`POST /api/chat/stream`** (true SSE streaming emitting `meta`, `token`, **`sentence`** with normalized `tts_text`, and `done`).
   - Added client helper `window.__bazStreamVoice` (`transcribeFast`, `translateFast`, `streamChat`) which feeds each completed sentence straight into offline Fatiman TTS (`window.__bazSpeakBazText`) for low-buffering playback.
4. **`4837b2a` — Full Settings Drawer, League/Team Logos, Official Thumbnails, Social/Hashtag Algorithm:**
   - Wired bottom dock **`Paramèt`** button + desktop rail shortcut directly to the **real `#settings-drawer`** (all existing tweaks, voice, themes, connectors, updates, feedback preserved) + added `✨ Konfigirasyon rapid (Bon Bagay!)` shortcut inside `#view-studio`.
   - Sports league badges (`⚽`, `🏀`, `🏈`, `⚾`, `🏒`) + real ESPN team logos (`referrerpolicy="no-referrer"`) + initials fallback.
   - Official news thumbnails (`referrerpolicy="no-referrer"`, `loading="lazy"`, clean `onerror="this.remove()"` fallback).
   - On-device personalized hashtag algorithm (`trackTopic` + `getRankedHashtags` using `localStorage.baz_topic_clicks`, `baz_setup`) + **`Sosyal & Videyo an dirèk`** live links (YouTube live/recent, X/Twitter live, Reddit, Mastodon, Hacker News).
5. **`d7909ba` — Variant 2 Waveform Trailing Dot:** Added `.baz-bar-6` animation delay to match the 5-bar + trailing dot logo.
6. **`1186a82` — ZIP / Global Diaspora Dialect Engine + Borrowed-Word Parity:**
   - Added **`GET /api/location/profile?zip=XXXXX` / `?region=...`** (free `api.zippopotam.us` + curated Haiti & global diaspora hubs: South FL, SWFL, Central FL, NYC, Boston, Monreyal, Pari, Seng Domeng, Santyago, São Paulo, Nasò, plus Haiti Lwès/Nò/Sid/Latibonit).
   - Wired ZIP/region picker into `V.setup()`, persisted to `localStorage.baz_region_profile`, injected into `POST /api/chat/stream` system prompt.
   - Expanded `_BRAND` (+16 diaspora places/apps) and `_LOAN` (+21 EN/FR/ES borrowed words) in **exact parity** across all 4 normalizers (`cloudflare/src/index.js`, `web/sdk/fatiman-onnx.js`, `kreyol-voice-bot/kreyol_normalizer_v2.py`, `FatimanNormalize.java`).

## Non-Negotiable Constraints (Do NOT Deviate / Revert)
- **Keep Variant 2 branding intact:** orange lower bowl `#FE5A2A`/`#FF4A1F`, ~50° slice to counter tip, 5-bar waveform + trailing dot (`baz_variant2.svg` + 9 regenerated PNGs).
- **Keep copy locks:** Tagline `Baz ou, toujou la.`, voice line `Pale ak Baz ou, m'ap tandew!`, signature `Bon Bagay!`, **zero `Ayibobo`** in shipped code.
- **Keep `2.5.1` splash crash fix:** `baz_splash.xml` must NEVER use `<bitmap android:src="@mipmap/ic_launcher"/>`. Use `@drawable/ic_launcher_foreground` vector layer item.
- **Keep `WEB_ASSETS` count = 30** (unless explicitly updating both `build_offline_apk.sh` and `MainActivity` offline map).
- **Keep permanent keystore untouched** (`9de0782b...768bf`) and lean ABI (`arm64-v8a` + `armeabi-v7a`, `.so=4`, `WASM=0`).
- **Keep 4-way normalizer parity:** Node `452/452`, Python `226/226`, Java `226/226` (`zzpwoteksyon_leaks=0`), corpus `10/10`, STT `6/6`.

## Where Muse Should Pick Up Next (Bug-Hunt & Improvements)
1. **Wire `window.__bazStreamVoice.streamChat()` directly into the main `#chat-form` submit handler** (with automatic fallback to `/api/chat` when offline or in research/multi-page mode) so **every** online voice/text turn streams tokens live and speaks sentence #1 immediately.
2. **Wire `transcribeFast()` (`/api/transcribe`)** into the mic recording finish path for faster editable transcript preview when online.
3. **Add `window.__bazTogglePause` hook** to native/Fatiman chunked playback so `#baz-float-pp` pauses & resumes **mid-answer on native Fatiman TTS** (not only `speechSynthesis` / stop fallback).
4. **Device-verify on Fred's phone:**
   - Cold-open `2.5.4` over `2.5.3` (no crash), confirm `diag app=2.5.4 native loaded=true`.
   - Test `#baz-float-pp` visibility/behavior while speaking.
   - Test `ZIP 33150` / `11226` / `Monreyal` dialect adaptation & weather city auto-sync.
   - Test official news thumbnails, ESPN team/league logos, social live links, and `Paramèt` drawer scroll/contrast across all 3 themes.
5. **Merge decision:** Once Fred confirms `2.5.4` on-device, fast-forward/merge `feat/baz-mockups-exact-ui` → `feat/baz-native-tts-phase2` (keep `main` untouched until Fred approves).
