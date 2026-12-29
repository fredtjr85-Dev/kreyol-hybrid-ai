# BAZ 1.6.7 (167) — Numbers MD fused + Teste vwa dynamic

Branch: `feat/baz-native-tts-phase2` (no merge). Base: 28b63ce (1.6.6
/app-version bump). Keystore untouched; Muse built/signed/uploaded no APK.
Worker `/app-version` intentionally STILL 1.6.6/166 pointing at the uploaded
1.6.6 APK — Antigravity: build permanent-signed 1.6.7 in-place, upload
baz-v1.6.7-offline.apk, THEN bump worker CURRENT_APP_VERSION to 1.6.7/167.

## Numbers (MD NUMBERS, fused, NO hyphen)
Canonical all layers: 21 venteyen 22 vennde 27 vennset 28 venntuit 29 vennnef,
31 tranteyen 32 trannde, 41 karanteyen, 61 swasanteyen 68 swasanntuit,
70 swasanndis 71 swasannonz 77 swasanndiset 78 swasanndizuit,
80 katreven 81 katrevenen (NOT katreven eyen) 88 katreventuit,
90 katrevendis 91 katrevenonz 99 katrevendiznef, 101 san en, 200 de san,
600 si san, mil/milyon/milya. Hyphenated input (venn-senk, swasant-onz,
katreven-en) fuses to MD form in every layer.
Root causes fixed: (1) every layer hyphenated compounds + accented suffixes
(venn-senk, katreven-diznèf) and cleanup regexes preserved hyphens;
(2) worker had a SECOND system htIntToWords (ven-de, swasann-dis, digits
>=1e9, no milya) — now delegates to V2, youn kept for 1;
(3) src/normalizer.py spaced forms (trant e en, swasann onz), cap 9999;
(4) Java no milya (mil milyon), no hundreds elision;
(5) elision regex \b broke on fused forms (vennsis moun) — now fused-safe;
(6) ordinal/vowel-unit nèf-only rules missed fused nef (99yèm, 29 an).

## Teste vwa dynamic (MD)
Was canned "27 desanm 2026, 7:25 AM". Now device clock/timezone every tap:
greeting by hour + "Jodi a se [jou] [dat] [mwa] [ane], li [lè]:[minit] AM/PM"
+ rotating line. Mode select: Rapid / Nimewo / Nuans difisil / Emosyon
(4 rotating lines each, numbers as digits through normalizer). Sentence
shown in #test-voice-text for replay/compare Fanm/Gason/pitch/rate.

## Tests
kreyol_test_vectors.json v2.0.0: 178 vectors (0-100 all + money/phone/time/
date/ordinal/percent/fraction/milya spots), idempotence checked.
python 178/178, node js-offline+worker 356/356, corpus 8/8,
test_normalizer 8/8. Java: no javac in Muse VM — Antigravity compile
harness against same JSON (FatimanNormalize.normalize + intWords).
Fred gate: airplane Teste vwa each mode (date/time correct, varies per tap),
numbers spoken venteyen/vennde/swasannonz/katrevenen.

---

# BAZ 1.6.7 (167) part 2 — Crash log/recovery, offline-first, Android lean/fast

Branch: `feat/baz-native-tts-phase2` (no merge). Base: 56c926b (1.6.7 numbers/Teste vwa on 28b63ce). Keystore untouched — Muse did not build/sign/upload
any APK. Worker `CURRENT_APP_VERSION` stays 1.6.6/166 until Antigravity
builds/uploads 1.6.7 permanent-signed, installs over 1.6.6, bumps /app-version.

## Root causes found (audit, plain reads)
1. **Silent close**: no `UncaughtExceptionHandler`, no JS error log, no
   `onRenderProcessGone`. A WebView renderer OOM on a 2–3 GB phone closed
   the app with zero trace. That matches "one crash, app closed briefly".
2. **First open, no internet**: cold start fired Fatiman preload (232 MB
   model), GPS location request, mic permission prompt, and an update-check
   network call — all before/without first paint. Offline bundled UI existed
   but had to fight all of that.
3. **Offline queue bug**: legacy drain submitted only `q[0]` and deleted the
   whole queue; offline questions otherwise hit a connection-error bubble.
4. **APK 305 MB**: Fatiman model ~232 MB (9 voices) + ONNX Runtime native
   libs for **4 ABIs** (x86/x86_64 are emulator-only) + `extractNativeLibs=true`
   duplicating .so files on disk at install.
5. **Jank**: 10 `backdrop-filter` blurs up to 24 px (glass themes) — the #1
   WebView scroll-jank source on low-end phones; images loaded eagerly.

## Implemented (safe wins)
### Crash + recovery
- Native: `UncaughtExceptionHandler` writes `filesDir/baz_crash.log` (time,
  kind, version/code, offline, mic state, Android SDK, device, stack; last
  crash only, 8 KB cap), then delegates to the previous handler.
- `onRenderProcessGone`: logs + recovers into bundled offline UI, no close.
- JS: `error`/`unhandledrejection` → `baz_crash_log_v1` (last 5, diag line).
- Paramèt > Dyagnostik (lazy-rendered on first drawer open): merged
  native+JS log view, **Pataje log la** (Android share sheet), **Efase log la**.
- Recovery: clean-exit flag + continuous draft snapshot (input debounce,
  pagehide, visibilitychange). Unclean exit → draft restored + Kreyòl card
  "BAZ te fèmen sanzatann…" + recovery entry in the log. Conversations were
  already persisted per turn; resume-state restore unchanged.
- Watchdog (5 s tick): TTS speaking >90 s → `stopAll()` + idle + log + card;
  mic stuck LISTENING (not hands-free) >75 s → IDLE + log. Hands-free and
  wake-armed are never touched.

### Offline-first / slow-net (rural Haiti)
- Honest badge above composer: `Offline — vwa ak zouti lokal aktif` /
  `Koneksyon ralanti (2g)` / `Ekonomi done ON` / `N kesyon ap tann koneksyon`.
  Updates on online/offline/`connection.change`.
- Data-saver toggle in Paramèt, auto-ON on 2G/save-data until user chooses:
  blur off, low-perf class, Bagay Nouvo served from on-device cache with
  **zero network** (fetch wrapper scoped to `/api/discovery` only).
- Offline submit: lè/dat, kalkilatris (arithmetic), konvèsyon (km/mi, kg/lb,
  °C/°F) answered on-device; everything else queues in `baz_offline_queue_v2`
  (max 20, deduped) with an honest Kreyòl card, drains sequentially on
  reconnect. Legacy queue migrated (fixes q[0]-only data loss).
- Native update check deferred 8 s and skipped offline.

### Lean / fast (no feature loss)
- Cold start: Fatiman preload deferred 2.5 s; **no mic or location
  permission prompt on first open** (on-demand only: WebChromeClient /
  wake enable / web `requestLocation()`).
- APK: ship `arm64-v8a + armeabi-v7a` only (build script + Gradle
  `abiFilters`); `extractNativeLibs=false` (.so already stored uncompressed
  + page-aligned by the script, so direct mmap works; saves the on-disk
  duplicate copy). **Device-verify install + first voice.**
- CSS: backdrop blur capped at 8 px ≤768 px; removed entirely under
  `baz-lowperf` (≤4 cores / ≤3 GB / data-saver); reduced-motion respected.
- Images `loading=lazy decoding=async`, incl. later-added discovery cards
  (debounced MutationObserver). Discovery/settings already lazy; kept so.
- Dead-code audit (report only, nothing deleted): embed tab + connectors
  (~126 app.js lines + drawer tab) ship inside the APK where they are
  web-only; `kreyol_calendar.json` duplicated at repo root and `web/`
  (identical 3,506 B); Google Fonts is a render-blocking external CSS on
  first open (offline = fallback font, acceptable). Splitting embed/
  connectors out of the APK bundle is a later, separately-tested step.

### Android integration (safe)
- **Share target**: `ACTION_SEND text/plain` "Mande BAZ" → text lands in the
  composer, user presses send (never auto-submits).
- **App shortcuts** (`res/xml/shortcuts.xml`, Kreyòl): Pale ak BAZ /
  Nouvèl Ayiti / Bagay Nouvo via `baz://pale|nouvel|bagay` deep links,
  `singleTop` + `onNewIntent`. Nouvèl goes through normal `submitText`
  (queues honestly offline).
- **Permissions in Kreyòl** in Paramèt: mikwo / lokalizasyon / entènèt /
  enstale mizajou — why, optional-or-not, live status where the web API
  allows. No new permissions added.
- Widget: **spec only** (below), not built — needs AppWidgetProvider +
  RemoteViews layout + update policy; untested native surface, do with
  device in hand.

## Size / perf before → after (measured from files)
| File | 1.6.6 | 1.6.7 | gzip 1.6.7 |
|---|---|---|---|
| web/app.js | 187,909 B | 204,330 B (+16,421) | 54,374 B |
| web/styles.css | 57,723 B | 59,121 B (+1,398) | 12,066 B |
| web/index.html | 33,781 B | 33,781 B (version strings only) | 7,685 B |
| MainActivity.java | 46,753 B | 51,491 B (+4,738) | — |
- APK estimate: dropping x86 + x86_64 ORT libs saves roughly **25–40 MB**
  (ORT AAR native libs are ~15–20 MB per ABI; verify with `unzip -l` on the
  built APK — Muse cannot build here). `extractNativeLibs=false` saves a
  further on-disk duplicate of the remaining .so set at install time.
  305 MB → est. **~265–280 MB**, model (232 MB) now the dominant remainder.
- Cold start: 4 eager jobs (model preload, GPS, mic prompt, update fetch)
  → 0 before first paint; preload at +2.5 s, update check at +8 s online-only.
- Scroll: max backdrop blur 24 px → 8 px on phones, 0 in low-perf/data-saver.
- Tests: `node --check web/app.js` OK; stubbed-DOM harness PASS (draft
  restore after unclean exit, legacy queue migration, offline calc answered
  not queued, offline question queued, 2G auto data-saver, discovery
  cache-only fetch, crash log text, queue drain on reconnect). XML parsed,
  `bash -n` build script OK. Java not compiled here — Antigravity build is
  the compile gate.

## Ranked suggestions NOT built (impact / effort / size)
### On-device AI (optional packs, never bloat base)
1. **Intent classifier** (rule+tiny model, <1 MB): route blag/quiz/nouvèl/
   tradiksyon offline instantly. Impact H / Effort L / Size XS. Do first.
2. **Embeddings semantic search** over Bible/songs/notes (multilingual
   MiniLM-class int8 ~25–40 MB pack + index): offline "chèche vèsè sou…".
   Impact H / Effort M / Size M pack.
3. **OCR camera** (ML Kit on-device text recognition, ~10 MB via Play
   services or bundled): devwa foto, dokiman. Impact H / Effort M.
4. **Translation pack** (NLLB-200 distilled int8, ~300–600 MB — too big for
   base; or smaller OPUS-MT ht pairs ~50–80 MB): offline tradiksyon bazik
   beyond phrases. Impact H / Effort M-H / Size L pack, Wi-Fi-only download.
5. **Better offline STT**: Whisper tiny/base int8 (~40–80 MB pack) ht-tuned
   vs Android SpeechRecognizer ht-HT weakness. Impact H / Effort H.
   Benchmark on Kreyòl corpus before replacing anything.
6. **Wake-word engine** (openWakeWord-class, ~1–3 MB): replace
   SpeechRecognizer cycling, battery win. Impact M-H / Effort M.
7. **Small LLM summarizer/chat** (1–3 B q4, 0.7–2 GB pack): offline chat
   beyond basics. Impact M (quality risk in Kreyòl) / Effort H / Size XL.
   Last; gate on Kreyòl test corpus.
8. **Voice emotion prosody** from text classifier (<1 MB) feeding existing
   expressive TTS. Impact M / Effort L-M.
9. **Image labeling** (ML Kit, ~5 MB): "ki sa sa ye?" camera. Impact M / Effort L.
Model manager UI (download optional, size/RAM disclosed, license checked,
resume + checksum) is the prerequisite for 2/4/5/7.

### Android integration
1. **Widget** (spec): 2×2 B-logo tap = Pale (baz://pale), row with Nouvèl /
   Bagay Nouvo / offline badge state; RemoteViews, no periodic update
   (battery), tap-only refresh. Impact M / Effort M.
2. **Notifications opt-in**: Bagay Nouvo digest + queue-drained notice,
   Kreyòl permission ask, off by default. Impact M / Effort M.
3. **Reminders/alarms/calendar intents** with confirm step. Impact M / Effort L-M.
4. **Call/SMS/maps intents** always with confirm. Impact M / Effort L.
5. **Bluetooth headset mic routing** + media-button (side-button exists).
   Impact M / Effort M, device-test heavy.
6. **Default assistant role** exploration (VoiceInteractionService).
   Impact H / Effort H, policy review needed.
7. **Android Auto** later. Impact L now / Effort H.
8. **APK split / downloadable packs**: base APK (UI + 1 voice) + voice pack
   + Bible/songbook packs; biggest storage win for low-end phones after the
   ABI trim. Impact H / Effort H (pack hosting, resume, integrity).

## Antigravity next
1. Build permanent-signed 1.6.7 (same keystore), install over 1.6.6.
   Report APK size + `unzip -l` ABI listing (verify x86 gone, est. above).
2. Device test: first open airplane mode (no permission prompts, bundled UI,
   offline badge, Fatiman voice); kill app mid-draft → reopen → draft +
   recovery card; Paramèt > Dyagnostik shows log, Pataje works; share text
   from another app into BAZ; long-press icon shortcuts; offline question
   queues then drains on reconnect; data-saver ON → Bagay Nouvo from cache.
3. Upload APK, bump Worker /app-version to 1.6.7/167.
