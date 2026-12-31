# BAZ 2.5.14/264 — search fix (function only, no deploy/build)

Past `11552f00` (2.5.13/263) on `feat/baz-mockups-exact-ui`.
No deploy, no APK build, `/app-version` stays 2.5.5/255, no Treg, no merge main.

## Contract fix
- Client recap + Moun sent `{q, tab:"Videyo"/"Tout"}` → worker 400, always
  empty. Now `{query, tab:"videyo"/"tout"}`; search tabs already `{query,tab}`.
- Worker accepts `{query||q}`, lowercases tab, reports
  `diag.param_mismatch="q->query"` when the old field is used.
- Contract tests cover recap, Moun, search tabs; zero `{q}` API payloads
  (remaining `{q:}` in app.js is quiz/history data, not API).

## Speed
- Jobs are thunks, not started promises: upstream cap 12 (fast search) /
  20 (deep), concurrency 6, per-source timeout 2.5s fast / 3.5s deep,
  deadline 4.5s fast / 7s deep returning partial results.
- Dedupe identical source calls (AlterPresse/HaitiLibre/VOA RSS and
  GDELT/HN/Mastodon each fired 2–3× before).
- Fast `/api/search`: one GDELT call total (Faces of Haiti priority),
  no scholarly, non-expanded DDG/Wikipedia.
- GDELT single-flight queue, min 5s spacing, 15m result cache,
  same-URL coalescing; waits counted in diag.
- Search cache by normalized query+tab+region+city: 15m fresh,
  stale-while-revalidate to 60m, concurrent same-key coalescing.
  In-isolate only (per Cloudflare isolate, not global).
- Client: AbortController cancel stale search/tab, sequence guard,
  350ms typing debounce; diag stored `window.__bazSearchDiag`.

## Metrics before/after
Before (live investigation 2026-12-31, deployed worker): single search
10.04s, ~28–32 upstream fetches, GDELT 4× concurrent, no cache,
recap/Moun empty (400).
After (local handler, mocked upstream 300ms/source — simulated, not
live): cache miss 642ms, 14 upstream fetches, 12/12 jobs completed,
0 timed out; cache hit 2ms, 0 upstream; `{q,tab:"Videyo"}` → 200,
tab normalized, mismatch flagged. Live numbers need Fred-approved
worker deploy.

Response `diag`: search_ms, upstream_count (jobs started + DDG/wiki),
jobs, completed, timed_out, partial, cache_hit, cache_stale,
gdelt_waits, gdelt_wait_ms, param_mismatch.

## Gates
baz264 28/28, baz263 8/8, baz262 12/12, baz261 22/22, hooks 10/10,
STT 6/6, node vectors 526/526, python 263/263, corpus 10/10,
syntax OK, blocked grep 0, Ayibobo 0. Java/aapt2 unchanged —
Antigravity harness pending (263/263 expected).

## Partial/missing
- Cache/GDELT queue are per-isolate; cross-isolate still relies on
  spacing being best-effort. No streaming/progressive UI (partial
  results return at deadline instead).
- Live verification pending deploy (held). Device proof pending.

## Antigravity pass-off
After Fred approval: pull head, style nothing new (function only),
permanent-signed in-place 2.5.14/264 only after Fred approval;
worker deploy + /app-version/Treg held until Fred OK. On deploy,
verify diag on recap/Moun/search and report live search_ms/upstream.
