# BAZ 2.5.15/265 — caches.default search cache (NO DEPLOY until Fred reviews)

## Partials logged (live deploy Step 1, 2026-12-31)
- Search live ~3.0s (was 10.04s pre-fix), upstream 14, partial deadline.
- `cache_hit:false` on repeats live — per-isolate Map L1 misses across
  isolates. Known pre-deploy, now fixed in code, not yet deployed.

## Fix
- L2 `caches.default` (shared per colo): key
  `https://baz-cache.invalid/search/<key>`, value `{t,value}`,
  `Cache-Control: public, max-age=3600`. L1 Map checked first; on L1
  miss/expired, edge read populates L1. Fresh 15m / SWR stale to 60m
  semantics unchanged. Put via `ctx.waitUntil` (fetch handler now takes
  ctx). Guarded: no `caches` (local/dev) → L1-only, no throw.
- First results <2.5s: fast search deadline 4.5s→2.4s, per-source
  timeout 2.5s→1.8s (partial results at deadline, slow sources dropped).
  Deep search unchanged (3.5s/7s).

## Measure (local/simulated, NOT live)
- baz265 test: fake shared edge cache, isolate reset → edge hit,
  producer not re-run (0 upstream); stale edge SWR; expired ignored.
- Simulated slow sources: first (partial) results 1802ms < 2500ms.
- Live re-measure requires Fred-approved deploy; target first <2.5s,
  repeat cache_hit:true.

## Gates
baz265 9/9, baz264 28/28, baz263 8/8, baz262 12/12, baz261 22/22,
hooks 10/10, STT 6/6, node vectors 526/526, python 263/263,
corpus 10/10, syntax OK, blocked grep 0, Ayibobo 0.
Java/aapt2 unchanged — Antigravity harness pending.

## Held
No deploy, no APK build, /app-version stays 2.5.5/255, no Treg, no main.
Antigravity: pull head, function only; deploy only after Fred reviews
this report.
