# BAZ 2.5.8/258 — Consolidated master implementation
Base: 453548ce on feat/baz-mockups-exact-ui. No merge main, no APK build,
/app-version + Treg held until Fred device pass + screenshot approval.
Permanent-signed in-place (Antigravity), no uninstall.

## Works (code + gates)
- Full-page tabs: Rechèch/Bagay Nèf/Aprann replace chat area; only header +
  bottom nav remain; composer/chat hidden behind tab (body.baz258-page).
- Paramèt screen-length frosted .98 panel, retracts via nav/tap-away;
  choice sheets S (lang, vitès) / M (vwa + preview) / L (tèm scroll),
  checkmark, persist, apply immediately; man1 -> Gason 1 display.
- Static Endepandans banner deleted at source (renderFestive no longer
  creates DOM); golden nugget carousel kept (tap/dots/speaker/dismiss prior).
- Konvèsasyon drawer: full height above nav, one scroll container,
  dark inputs, no white, Paramèt & Konektè wired to Koneksyon section.
- Aprann score review: tap Eskò -> correct/wrong, streak, category, reset;
  history recorded per answer; close X via sheet.
- Interest cards: choose-all storage (baz_pou_ou_all), 4 slots rotate
  staggered 7s, reduced-motion respected; pin storage reserved.
- Moun k ap fè bagay: Bagay Nèf section + category chips, cards from
  /api/search, tap opens in-app media frame; no guessed social handles.
- Media frames: YouTube embed in-app, article/social framed webview,
  explicit Louvri deyò only external path, Koute + Pi renmen, source/domain.
- Sports/weather/news Sous auto-open; SPORTS -> ESPÒ; consistent logos.
- Cleanup: pencil FAB 0 DOM, watermark opacity .05, offline pill once then
  header wording matches mode, Rechaje -> Telechaje APK, chips scroll-x fade,
  composer slim.
- TTS normalizer initials/years/names + vectors (see gate counts in report).

## Partial / device-pending
- Realtime voice targets (<1.2s first audio etc.): streaming pipeline exists
  from 2.5.7 (__bazStreamVoice); diag counters exposed (__baz258.diag);
  numbers must be measured on device, not claimed here.
- Mini-player while scrolling/tabs: not implemented this pass.
- Audio/radio player bar, image lightbox pinch-zoom: partial (frame only).
- Sports tap: 1-2 recap rule in modal (YouTube + ESPN); Plis opsyon /
  Rekòmandasyon below not yet built.
- Interest pin UI (long-press) + swipe-per-slot: storage + rotation only.
- Moun profile page: frame with story/listen/favorite; verified social
  links only when source provides them (never guessed).
- Overflow at 390x844/360x740: rendered proof sheets, not device capture.
- Cold open, wake/noise, long-read: device gate for Antigravity/Fred.

## Missing (honest)
- No APK built, /app-version not bumped, Treg held (per spec).
- Bagay Nèf real thumbnails depend on API payload; gradient fallback branded.

## Antigravity pass-off (after Fred screenshot approval only)
Pull head from report, build permanent-signed 2.5.8/258 in-place over 2.5.7,
cold-open verify diag native=2.5.8 bundle=2.5.8 source=bundled, device-test
full-page tabs (zero composer behind), drawer scroll, dropdowns, score
review, carousel rotation, media frame; upload, report size/sha256.
Bump /app-version + Treg only after Fred device pass.
