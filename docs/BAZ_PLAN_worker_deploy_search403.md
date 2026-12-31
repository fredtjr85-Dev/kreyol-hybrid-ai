# BAZ worker deploy plan + /api/search 403 investigation (2026-12-31)

Status: PLAN ONLY. No deploy until Fred OK. /app-version stays 2.5.5/255.
Local head: 45ba4e79 (2.5.12/262) on feat/baz-mockups-exact-ui.
Worker code: cloudflare/src/index.js, CURRENT_APP_VERSION="2.5.5", CODE=255 (already correct in code).

## Evidence (live, safe rate: 3 search calls total + 1 conc-2 pair)
- GET /app-version -> 200, latest 2.5.5/255. Correct, must not change on deploy.
- POST /api/weather {} -> 200 {place:"",lat:0,lon:0} = OLD live code (0,0 bug still live).
  New code returns 400 choose_location/needs_location. Not yet deployed.
- POST /api/sports {leagues:["grenadye"]} -> 200, games=0 (no Haiti fixture now; league-tag fix unverifiable live until a fifa.world slate exists).
- POST /api/search single -> 200 in 10.04s, 17 results, sources mostly blank.
- POST /api/search x2 concurrent (device recap pattern) -> both 200, 9.96s/9.99s, 24 results each.
- No worker-level 403 observed. Every search waits ~full 9.5s upstream abort window:
  at least one upstream hangs/throttles every time, and failures are swallowed as [].

## Root cause analysis (code)
1. Fan-out: one tab=tout (deep) /api/search fires ~28-32 upstream fetches:
   gatherConnectedSources jobs (~20: 2x GDELT site-search, Google News RSS x2-3,
   AlterPresse, HaitiLibre, VOA, 6 Haitian RSS, UN RSS, GDELT world, Bing RSS x2,
   GDELT HT, Mastodon, HN, searchWebZeroCost expanded = DDG+2 wiki+3 extracts,
   Crossref+OpenAlex, Wikimedia Commons) PLUS handler's parallel searchWebZeroCost.
   Cloudflare free-plan subrequest cap is 50/invocation; deep search is within ~20 of it
   before redirects. Recap tap = 2 parallel searches = ~60 upstream from one tap.
2. GDELT: code's own SOURCE_LIMITS note says ~1 req/5s. One search fires 4 GDELT calls
   simultaneously (facesofhaiti, rotating tier-1, world, HT). Prime 403/429 suspect.
   Google News RSS + Bing RSS from Cloudflare egress IPs are the other classic 403 sources.
3. No /api/search cache, no in-flight coalescing, no per-provider backoff/circuit-breaker,
   no provider status diag: _fetchRss/fetchGdelt/etc return [] on !ok, so a 403 is
   invisible — search just returns thinner results after 10s.
4. Client multipliers: tab switch refires doSearch with no debounce/single-flight;
   recap fires Videyo+Tout in parallel; home loads discovery+weather+sports+search surfaces.
5. Client bug found: recap q() and loadMoun send {q:...} not {query:...} and capitalized
   tabs ("Videyo"/"Tout") not in worker whitelist -> query empty -> 400, results [].
   Recap/Moun search currently cannot succeed regardless of 403s. Fix client or accept q alias worker-side.

## Device throttling risk
- Latency: ~10s per search even when it "works" (waits slowest upstream to abort).
- Upstream bans: repeated 4x GDELT bursts + Google/Bing RSS from shared CF egress can
  get the worker's egress throttled harder (403/429), degrading all users, not just device.
- Battery/data: ~60 upstream-backed responses per recap tap, no cache reuse on tab flips.

## Recommended fixes (before or with deploy; function only)
P0: worker /api/search cache (Cache API or in-memory, key=query+tab+region, TTL 15m news / 60m deep) + in-flight coalescing.
P0: GDELT single call per search (merge domain/world/HT into one query) or serialize with >=5s spacing + circuit-breaker on 403/429 (skip provider 15m).
P1: tab-aware fan-out (nouvel: news jobs only; videyo/imaj: media jobs only; tout/deep: full) — cuts most searches to <12 upstream.
P1: provider diag in response (opt-in ?diag=1): per-provider status/count/ms, so next 403 is named, not guessed.
P1: client single-flight + 400ms debounce on tab switch; recap = one search call, rank client-side; fix {q}->{query} + lowercase tabs.
P2: reduce gather abort 9.5s -> 6s with partial-results return (Promise.allSettled + deadline race).

## Deploy plan (only on Fred OK)
Pre: gates green (node 526, python 263, corpus 10, STT 6, hooks 10, baz261 22, baz262 12, Ayibobo 0);
confirm wrangler account = fjtrealestate (wrangler.jsonc account_id pinned), name kreyol-hybrid-ai.
Note: wrangler deploy also uploads ../web assets (2.5.12 web UI for browser visitors;
bundled-first APK unaffected). CURRENT_APP_VERSION stays 2.5.5/255 in code — do not bump.
Deploy: cd cloudflare && npx wrangler deploy   (record version id from output for rollback)
Verify live (safe rate, sequential):
 1. GET /app-version -> still 2.5.5/255, notes unchanged.
 2. POST /api/weather {} -> 400 choose_location, needs_location:true, no place/lat/lon invented.
 3. POST /api/weather {lat:27.27,lon:-80.33} -> 200 place "Kote w ye a" (no city label invented).
 4. POST /api/weather {city:"Port St. Lucie"} -> 200 real place + temp.
 5. POST /api/sports {leagues:["grenadye","NBA"]} -> 200; any non-Haiti fifa.world game league != Grenadye
    (label "Foutbòl Entènasyonal"); Haiti game, if present, = "Foutbòl Ayiti / Grenadye".
 6. POST /api/search single -> 200, record latency + result count (expect ~10s until P0/P1 fixes land).
Rollback: npx wrangler rollback <previous-version-id> (capture current version id BEFORE deploy via wrangler deployments list).
Held: /app-version bump, Treg, merge main, APK build — all unchanged by this deploy.
