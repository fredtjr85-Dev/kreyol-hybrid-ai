# BAZ 2.5.10/260 — review flags answered + function hooks (no styling)
Base 2336cf29 feat/baz-mockups-exact-ui. Antigravity styles .baz260-*.
No APK build, /app-version + Treg held, no merge main.

## Review file
BAZ-2.5.9-REVIEW-HANDOFF.md was NOT found in repo (GitHub code search 0),
workspace, or branch docs at 2336cf29. Flags below are the ones Fred named:
version jump, diff stat, metric values, sports ranking, cache/embed tests.
If Antigravity has the file locally, push it and remaining flags get answered.

## Flags
1. Version jump: none. Sequence 2.5.7/257 (453548c) -> 2.5.8/258 (38c5837)
   -> 2.5.9/259 (2336cf2) -> 2.5.10/260 (this). 2.5.9 was a new increment
   because Fred rejected 2.5.8 design and ordered technical-lane-only work;
   it was not a skip or renumber. version.json is single source.
2. Diff stat 2.5.9: 4 files, +144/-17 vs 2.5.8 (web/app.js +122/-?,
   cloudflare/src/index.js 4, version.json 6, handoff doc +29).
   Cumulative 2.5.7->2.5.9: 11 files +944/-47, mostly 2.5.8 styles.css/app.js.
   This commit: see report.
3. Metric values: NO measured values exist yet — honest. 2.5.9 only
   instrumented streamChat (ttft = first token ms, firstAudio = first
   sentence ms, gaps = mean sentence gap ms, underruns = stream errors,
   endpoint = total ms, sentences count), persisted baz258_voice_diag.
   Values appear only after a real device voice turn; diag shows "-"
   until then. Nothing was fabricated or hard-coded.
4. Sports ranking: worker fetchSportsFree sorts my-teams first
   (baz_sports_teams substring match, mine=true), then date ascending,
   cap 16, spoken top 6. No pay-to-rank, no league prestige ranking.
   Grenadye label only when Haiti actually plays (2.5.9 mislabel fix).
   Same logic now unit-tested as BazMediaHooks.rankSports.
5. Cache/embed tests: added tests/test_baz260_hooks.mjs 10/10 —
   cacheState none/fresh/stale+age+timestamp; embedBlocked false <6s,
   true at 6s unloaded, never when loaded (matches 2.5.9 observer);
   rankSports mine-first/date/no-mutation. Existing cache behavior:
   real API -> last real cache with t timestamp -> honest unavailable;
   fake weather/carousel fallbacks deleted in 2.5.9.

## Hooks built (function only, zero CSS)
web/sdk/baz-media-hooks.js (staged in assets/web, loaded before app.js):
- miniPlayer: open(item,mediaEl)/play/pause/toggle/seek(frac)/close/state,
  events open/play/pause/seek/close, unstyled .baz260-miniplayer DOM.
- lightbox: open(list,start)/next/prev/close/state, Esc/arrows, backdrop
  click, focus return, count, image+video, .baz260-lightbox DOM.
- plisOpsyon: open([{label,disabled,onSelect}],anchor)/close/state,
  outside-click/Esc close, select event, .baz260-plis DOM.
Wiring in app.js: window.__baz260 {miniPlayer,lightbox,plisOpsyon,
cacheState,embedBlocked,rankSports,onAction}; delegation attributes
data-baz-lightbox / data-baz-miniplayer / data-baz-plis (JSON).
Antigravity: style .baz260-*, place triggers, set __baz260.onAction.

## Gates
node vectors 526/526, python 263/263, corpus 10/10, STT 6/6,
hooks 10/10, Ayibobo 0, syntax/bash OK, stale-version scan clean.
Java/aapt2: no Java/res changes this commit; Antigravity harness pending
(Java vectors expected 263/263).

## Works / partial / missing
Works: hooks logic+DOM+events, delegation, tests, flag answers above.
Partial: hooks not yet placed in screens (design lane), metrics unmeasured
until device turn, Java harness pending.
Missing: styling (Antigravity), APK, /app-version bump (held).
