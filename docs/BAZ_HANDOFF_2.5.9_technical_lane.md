# BAZ 2.5.9/259 — technical lane only (design rejected, no design decisions)
Base 38c58370 feat/baz-mockups-exact-ui. Routing/scroll/sheet logic preserved.
No colors/fonts/layout changed. No APK build, /app-version + Treg held.

## Works
- Proof/fake data stripped: weather fake fallback (28C invented) deleted;
  carousel static fallback cards deleted. Real API data, else last real
  cached payload with timestamp, else honest unavailable message.
- Real data verified live 2026-12-31: /api/discovery (Rezo Nòdwès card
  dated 2026-12-31), /api/weather Port St. Lucie 27.8C, /api/sports ESPN.
- Moun fetch fixed to apiBase (was relative, broken bundled).
- Interest rotation: real content swap staggered 7s, pins respected,
  click asks correct question (was flip-animation only).
- Realtime metrics: streamChat instrumented ttft/firstAudio/gaps/
  endpoint/underruns persisted to baz258_voice_diag (was read-only).
- Sports 1-2 recap: modal external search links intercepted, in-app
  frame from real /api/search max 2 items; league mislabel fixed
  (Argentina-Spain no longer "Grenadye", now Foutbòl Entènasyonal).
- Media frame blocked-embed detection with honest fallback note.
- Normalizer unchanged, gates: node 526/526 python 263/263 corpus 10/10
  STT 6/6 Ayibobo 0 syntax OK.

## Partial
- Java vectors pending Antigravity harness (expected 263/263).
- Realtime numbers device-measured only; instrumentation now records.
- Mini-player/lightbox/sports Plis opsyon: not built (design lane).

## Missing
- No APK, no /app-version bump, screenshots are data proof not design.
