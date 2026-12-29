# BAZ 1.9.0/190 — Bagay Nèf + visual search split + multilingual read
Base 1115793 (Antigravity 1.8.1 bump preserved; worker /app-version stays 1.8.1 until APK upload). No merge main, keystore untouched.
## Shipped
- Multilingual read-original: per-paragraph detect ht/fr/es/en/pt-BR, native voice per segment, Kreyòl via Fatiman, never translate; Li orijinal button on answers; pause/resume + stop mute.
- Upload+Send: attachment bar Voye fichye a button + caption hint (existing analyze pipeline, preview/remove).
- Bagay Nouvo -> Bagay Nèf baked-in: home brief (tap loads max 3 live cards, read aloud, why-shown), default ON, collapsed/tap-only, never popup/chat clutter. Shortcut labels renamed.
- Clean home: greeting + 3 suggestion list when chat empty.
- Chat/Rechèch split: toggle above composer; Rechèch panel tabs Tout/Imaj/Videyo/Sit/Nouvèl/Tandans, visual cards, Mande BAZ sou sa -> chat, sponsor slot disabled labeled.
- Worker POST /api/search: DDG Instant Answers + Google/Bing RSS + GDELT + Haiti sources + Commons + Reddit/Bluesky/HN (zero-cost, no duck.ai scraping), tab classification, dedupe.
## Provider comparison (zero-cost)
DDG Instant (free, sparse) + RSS/GDELT (free, dated) chosen; Brave free tier/SearXNG self-host = later Fred-approved; duck.ai no official integration, not scraped.
## Gates
Full Java compile, Java vectors, node, python, corpus, aapt2, syntax, diff audit.
## Antigravity
Build permanent-signed 1.9.0/190 over 1.8.1, verify diag app=1.9.0, home Bagay Nèf, Rechèch tabs visual, upload+send, fr/es/en/pt read-original, mute/pause, upload APK, bump /app-version 1.9.0.
Fred acceptance: open app clean home + Bagay Nèf brief, chat uncluttered, search visual separate, foreign paragraph read native, upload+send analyzes, mute instant.

## Theme save bug + more designs (MD __8__)
Root cause: collectSettingsFromUI forced theme to light/navy on Aplike & Sove, wiping Vè Lannwit. Fixed single-source baz_theme + Android SharedPreferences backup (NativeBridge set/getThemePref), old-key migration, dropdown/cards sync.
New themes: Ayiti Ble-Wouj, Solèy Leve, Lanmè Karayib, Kafe Kreyòl, Bwa Kayiman, Kanaval, Papye Ansyen, Nwa Pi OLED (13 total). Tweaks: accent picker, animation level, auto system/time/festive, live mini preview, reset, export/import. Paramèt drawer opaque solid, clean scroll.
Acceptance: pick Vè Lannwit, Aplike & Sove, close, restart — still Vè Lannwit.
