# BAZ 2.5.10 — remaining review answers (evidence)
Branch feat/baz-mockups-exact-ui, base head 93abffa8. No APK, /app-version+Treg held, no merge.

## 1. Sports recap "1-2" ranking logic — exact, with flaw
Code: web/app.js sports recap handler (~line 8576).
- Trigger: click on youtube.com/results or espn.com/search link inside
  .baz255-modal-wrap; default navigation prevented (in-app only).
- Query: modal <h3> title + " highlights video" (YouTube) or
  " stats recap" (ESPN), POST /api/search, tab Videyo / Tout.
- Ranking: NONE applied client-side. Order is exactly /api/search return
  order. items = results.slice(0,2) — cap 2 — but only items[0] is opened
  in openMediaFrame. Item #2 is fetched/capped and currently UNUSED.
  Honest status: "1-2" = max-2 cap, effectively top-1 shown. Showing #2
  (next/related) is missing, not done.
- Fallback: 0 items or fetch error -> ask BAZ "Ban m rezime match <title>
  ak sous" (chat answer with sources), never external browser.
- Separate game ranking (list, not recap): worker fetchSportsFree and
  BazMediaHooks.rankSports — my-teams substring match first (mine=true),
  then date ascending; worker caps 16 games, spoken top 6, per-league
  ESPN events slice(0,8), leagues slice(0,6). No pay/league-prestige rank.
  Home cards additionally pin Haiti/Grenadye first, show slice(0,6).

## 2. Exact diff stats (git diff, verified locally)
- 2.5.7->2.5.8 (453548c..38c5837): 10 files, +805/-35
  FatimanNormalize.java, cloudflare/src/index.js, docs 2.5.8,
  kreyol_normalizer_v2.py, kreyol_test_vectors.json, version.json,
  web/app.js, web/index.html, web/sdk/fatiman-onnx.js, web/styles.css
- 2.5.8->2.5.9 (38c5837..2336cf2): 4 files, +144/-17
  cloudflare/src/index.js (+/-4 lines), docs 2.5.9 (+29),
  version.json, web/app.js (122 lines touched)
- 2.5.7->2.5.9 cumulative: 11 files, +944/-47
- 2.5.9->2.5.10 (2336cf2..93abffa): 7 files, +284/-4
  build_offline_apk.sh 1/1, version.json 2/2, web/app.js 23/1,
  web/index.html 1/0, docs 2.5.10 +61, tests/test_baz260_hooks.mjs +25,
  web/sdk/baz-media-hooks.js +171

## 3. Cache TTLs — exact inventory
Client (localStorage): NO TTL/expiry enforced — honest gap.
- baz_discovery_cache {t,cards<=8}: painted immediately, then live
  /api/discovery replaces; age only shown via diag discoveryCacheAt.
- baz_discovery_cache_v2 {cards,generated_at}: panel + data-saver serve;
  refreshed on open; no age cutoff.
- baz_wx_cache_<city> {t,d}: used ONLY when live weather fails/empty;
  no age cutoff, timestamp stored but not displayed as age. Gap.
- baz_reply_cache_v1: max 50 entries FIFO, no TTL.
- baz-tts-audio-cache-v1 (Cache Storage): no TTL/eviction coded. Gap.
Worker memory caches (_cacheSet exp=now+ttl, FIFO cap):
- geocode reverse/forward/reverse-full, census geocode: 24h
- POI/Overpass places: 30min; Census ACS: 24h (cap 150, others 200)
Worker HTTP Cache-Control:
- /api/geocode 3600s, /api/places 1800s, /api/census 86400s (errors no-store)
- HTML/app-version/models-status: no-store; versioned/brand assets:
  86400s + stale-while-revalidate 604800s; other assets 3600s must-revalidate
Discovery freshness (not cache TTL): cards older than 48h or >6h future
dropped server-side (DISC_FRESH_MS).
cacheState(entry,now,maxAgeMs) hook exists+tested but callers do not yet
pass a maxAge — TTL policy decision pending (suggest discovery 6h,
weather 3h display-age; not implemented, design/owner call).

## 4. Embed timeout 6s — justification + limits
Code: MutationObserver on .baz258-webframe, load event sets loaded=true;
at 6000ms if !loaded and frame still in DOM, appends honest note
"Sous la pa kite l parèt anndan app la — sèvi ak Louvri deyò oswa Koute."
Hook: embedBlocked(loaded,elapsed,timeout=6000), tested 5999=false,
6000=true, loaded never blocked.
Why 6s: heuristic, NOT measured on device — stated plainly. Long enough
that slow 3G/4G embeds that will load usually fire load; short enough user
is not staring at blank frame. Failure mode is soft: note added, frame NOT
removed, late load still displays; false positive cost = extra note only.
Known limit: X-Frame-Options/CSP-blocked frames may still fire load in
some WebViews (blank page) -> false negative possible; no content check
possible cross-origin. Device timing data pending; tune from real loads.

## Gates / status
See report. Works: answers above from code. Partial: recap #2 unused,
client cache TTL unenforced, embed timing unmeasured. Missing: APK/build
(held), Java harness (Antigravity), styling hooks (Antigravity).
