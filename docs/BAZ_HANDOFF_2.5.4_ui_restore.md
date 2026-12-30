# BAZ 2.5.4/254 maintenance — NO BUILD until Fred approves screenshots
Old working system underneath, mockup skin on top. Variant 2 + 2.5.1 splash crash fix untouched (zero <bitmap> in splash). Voice/STT/TTS/search/data unchanged.

## Audit: what 2.5.3 broke (diff vs 2.5.1 last working UI)
1. Full-screen `.baz253-view` inset:0 z55 covered topbar/composer; bottom nav floating at bottom:74px z60 covered composer — panels covering each other, wrong stacking.
2. `body{background:...}` override in 2.5.3 CSS broke every theme (settings looked changed/unrecognizable).
3. Konfigire nav opened a fake setup view instead of the real Paramèt drawer — real controls (lang/voice/theme/personality/regions) unreachable from nav, looked removed. Index/settings IDs themselves were never deleted (140 ids, 0 removed — verified 2.5.1 vs 2.5.4).
4. Home carousel never mounted on device: baz203 `chatStarted()` counted ANY `.msg` incl. greeting/home as chat-started; mount host `baz190-home` often absent (home is `.empty-state`); fetch-empty = no carousel at all; no video cards, no progress.
5. Golden nugget hidden by 2.0.2 ticker CSS; ticker superseded by carousel but nugget stayed hidden.
6. Desktop rail z40 + `.chat-main{margin-right:310px}` squeezed chat; side-panel cards injected as chat-ask buttons.

## Restored / fixed in 2.5.4
- Settings: Konfigire opens REAL settings drawer; every prior control same id/name/value/persistence (language-select, fatiman-voice-select, personality-select, ui-theme-select Nwa Vèt/Lavann Klè/Vè Lannwit+13, speech rate/pitch, wake/handsfree/conversation, connected toggles, regions/topics, weather city, sports leagues/teams, export, connectors, embed, dev). Auto-save/Aplike & Sove + baz_theme persistence unchanged. Drawer partial (min(430px,94vw)), frosted.
- Panels: one at a time (sheet/settings/history/overflow/attach close each other), z contract composer 40 < bottom nav 45 < sheet 65 < backdrop 68 < modal 70 < overflow 72. Sheet partial: top 64px, bottom above composer+nav, rounded, frosted, X/Esc closes. History partial left, settings partial right.
- Home mockup 01: carousel mounts in empty-state before bento, user-message-only chat detection, fallback cards if fetch empty (news/video/weather/sports), real thumbnails when API gives image, video play overlay + YouTube in-app embed in detail, auto-advance 4s + progress bar + dots, swipe, pause on touch/detail. Capability carousel below, golden nugget visible again, Bon Bagay, composer mic/B, bottom nav Akèy/Rechèch/Bagay Nèf/Aprann/Konfigire with icons at very bottom (composer above it). No Pale ak BAZ card, no static Ekonomi ON, no white pills.
- Rechèch/Bagay/Aprann/Setup/Article sheets wired to real ask/search as before, reskinned only.

## Acceptance 01-12 (rendered proof sheet, NOT device capture)
01 Home PASS* 02 Chat PASS* 03 Rechèch PASS* 04 Bagay Nèf PASS* 05 Side panel PASS* 06 Settings restored PASS* 07 Voice/Attach PARTIAL (device: wake/noise/arm-length) 08 Themes PASS* (body override removed) 09 Desktop PASS* 10 Setup PASS* 11 Aprann PASS* 12 Article PASS*
*code/render proof; Fred device proof pending. Carousel shown mid-rotation (card 2, progress ~60%, video card) in proof sheet.
Partial/missing honest: live thumbnail/video availability depends on discovery API response; cold-open/wake/mic-noise/long-read = device pending.

## Gates
Full Java compile OK; Java vectors 226/226 leaks 0; node 452/452; python 226/226; corpus 10/10; STT decrypt 6/6; aapt2 compile+link OK; node --check + bash -n OK; Ayibobo 0; splash bitmap 0. Diff vs 2.5.3: 5 files + this doc, no mass deletions.
NO Antigravity build until Fred approves screenshots.
