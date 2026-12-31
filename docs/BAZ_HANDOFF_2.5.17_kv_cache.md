# BAZ 2.5.17/267 — KV search cache L2 (NO deploy)

Fred decision B (2026-12-31): KV namespace cache, edge-cache code
dormant for custom domain. Past 2.5.16/266 `e0690e2c`.

## Works (harness-proven)
- Layers: L1 per-isolate Map -> **KV** -> edge Cache API (only when
  `edgeEnabled`; handler passes false on `*.workers.dev`, so edge is
  dormant there and active again on a custom-domain route).
- KV key: `search:v1:` + sha256 hex of normalized composite
  query|tab|region|city|lang (all folded case/diacritics/space).
  City retained beyond Fred's query+tab+region+lang list because
  results are city-scoped; dropping it would cross-serve cities.
- TTL: `expirationTtl: 900` exactly. SWR: KV entry aged >=12m
  (inside TTL) served immediately (`cache_stale:true`) while one
  background revalidate rewrites it; L1 stale-to-60m SWR unchanged;
  concurrent same-key coalescing unchanged.
- Write-limit guard (KV writes are the scarce free-tier op): only
  successful populated results written. Empty -> 0 writes and not
  pinned in L1; thin-partial (<3 results, `metrics.partial`) -> 0
  KV writes; value >256KB -> skipped. Skips counted in diag.
- Diag: `cache_source`/`cache_layer` l1|kv|edge|coalesced|miss,
  `kv_bound`, `kv_gets/get_hits/puts/put_errors/get_errors`,
  `kv_skipped_empty/thin`, `kv_last_error`. Errors surfaced, never
  swallowed; KV failure degrades to producer (no crash).
- Binding `SEARCH_CACHE_KV` declared in `cloudflare/wrangler.jsonc`
  with placeholder id: deploy fails loudly until namespace created
  and id filled in. Code no-ops if binding absent (`kv_bound:false`).
  Checked 2026-12-31: account has no BAZ KV namespace yet
  (only klozings-os-gws-cache, real-estate-crm-cache) — creation
  held with deploy, per Fred.

## Gates
baz267 kv-cache **21/21** (hash/normalization, TTL900 write, isolate-
reset KV hit 0 upstream, SWR stale+rewrite, fresh no-rewrite,
empty/thin guards, error surfacing, edge dormant/active), baz260
10/10, 261 22/22, 262 12/12, 263 8/8, 264 28/28, 265 9/9, 266 15/15,
STT 6/6, node vectors 526/526, python 263/263, corpus 10/10,
syntax OK, Ayibobo 0, blocked grep 0. `/app-version` code stays
2.5.5/255. Java/aapt2 unchanged — Antigravity harness pending.

## Partial / missing (honest)
- No live KV hit yet: namespace not created, binding id placeholder,
  deploy held until Fred approves with this report.
- KV is eventually consistent (writes can take ~60s to propagate
  globally); same-colo 2nd call should hit, cross-colo may miss once.
- SWR window is last 3m of TTL by design (entry expires at 900s;
  no stale entry exists past expiry in KV — L1 covers 15–60m stale
  per-isolate only).

## Deploy sequence (only on Fred OK)
1. `cd cloudflare && npx wrangler kv namespace create baz-search-cache`
2. Paste returned id into `kv_namespaces[0].id` in wrangler.jsonc, commit.
3. Deploy worker code only; `/app-version` stays 2.5.5/255;
   rollback target = current live version (record before deploy).
4. Verify live: search miss -> 2nd call `cache_source:"kv"`,
   `kv_puts>=1`, recap/Moun populated, weather choose-location,
   league tag, blocked 0. Rollback on fail.
No build/Treg/main.
