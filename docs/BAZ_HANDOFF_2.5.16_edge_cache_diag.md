# BAZ 2.5.16/266 — edge cache miss/miss diagnosis (NO deploy)

## Root cause (exact)
Worker is served from `kreyol-hybrid-ai.fjtrealestate.workers.dev`.
Cloudflare Cache API (`caches.default`) is functional only on
custom-domain routes; on `*.workers.dev` put/match are inert
(developers.cloudflare.com/workers/runtime-apis/cache). Live 2.5.15:
put resolved, stored nothing, next isolate missed again (F,F,F,T,T,F =
per-isolate L1 pattern). Rolled back to 46ca8f3f correctly.

Checked and NOT the cause:
- POST vs GET: synthetic key was already a GET Request; POST body never
  passed to put/match. put throws on non-GET — never happened.
- Headers: put response was Content-Type + `public, max-age=3600`,
  no Set-Cookie (never stored), no Vary:* (throws). Clean.
- Key construction: deterministic encodeURIComponent of composite key.
  Weakness only: region/city unfolded, lang missing.
- Error visibility: put/match errors were swallowed (.catch(()=>{})),
  and put() resolves even when nothing stored — failure was invisible.
- Per-colo: cache contents never replicate between data centers.

## Fix in 2.5.16 (function only, no deploy)
- Synthetic GET key URL: /api/search-cache?q=&tab=&region=&city=&lang=
  all parts folded (case/diacritics/space); lang added to key.
- TTL 15m: Cache-Control public, max-age=900 (was 3600; edge SWR
  stale window now ends at 15m, L1 stale-to-60m unchanged).
- Diag surfaced: cache_layer l1|edge|coalesced|miss,
  edge_cache_host workers.dev-inert|custom-domain, edge puts/errors/
  get-hits/last-error. Errors counted, never swallowed.
- Harness tests/test_baz266_edge_diag.mjs 15/15: CF-rules fake cache
  (GET-only, Vary:*, Set-Cookie), key normalization, TTL/headers,
  isolate-reset edge hit, put-error surfacing, workers.dev inert
  miss/miss reproduction.

## Decision needed before any redeploy (Fred)
Code alone cannot produce a live edge hit on workers.dev. Options:
A) Custom-domain route for the Worker (e.g. api.<domain>) — Cache API
   becomes functional; app apiBase change + APK/bundled update.
B) KV namespace binding as L2 (works on workers.dev, global-ish,
   15m TTL native) — new binding in wrangler.jsonc, no domain change.
C) Accept per-isolate L1 only (current rolled-back 2.5.14 behavior).
No deploy/build/app-version/Treg/main until Fred picks + approves.
