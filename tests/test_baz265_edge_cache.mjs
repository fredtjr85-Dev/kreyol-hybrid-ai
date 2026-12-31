// BAZ 2.5.15: caches.default L2 search cache + first-results <2.5s.
// Partials logged: live search ~3.0s, cache_hit false (per-isolate miss).
import assert from "node:assert";
const { __bazSearch } = await import("../cloudflare/src/index.js");
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// Fake caches.default shared across "isolates" (reset() = new isolate L1)
const store = new Map();
const fakeEdge = {
  async match(req) { const v = store.get(req.url); return v ? new Response(v) : undefined; },
  async put(req, res) { store.set(req.url, await res.text()); },
};
__bazSearch.setEdgeCache(fakeEdge);
__bazSearch.reset();
let produced = 0;
const producer = async () => { produced++; return { results: [{ title: "x" }], metrics: {} }; };

// Miss -> produce + edge put
let r = await __bazSearch.cached("k1", producer);
ok(!r.cache_hit && produced === 1, "first miss produces");
await new Promise((s) => setTimeout(s, 20)); // let fire-and-forget put land
ok(store.size === 1, "edge L2 written");

// New isolate: L1 cleared, edge hit, no producer (the live partial fixed)
__bazSearch.reset();
r = await __bazSearch.cached("k1", producer);
ok(r.cache_hit && !r.cache_stale && produced === 1, "edge hit after isolate reset, 0 upstream");

// Stale edge entry (20m old): served stale immediately + revalidate
store.clear(); __bazSearch.reset();
store.set("https://baz-cache.invalid/search/k2",
  JSON.stringify({ t: Date.now() - 20 * 60 * 1000, value: { results: [{ title: "old" }] } }));
r = await __bazSearch.cached("k2", producer);
ok(r.cache_hit && r.cache_stale && r.value.results[0].title === "old", "stale edge served SWR");

// Expired edge entry (61m): not served, producer runs
store.clear(); __bazSearch.reset();
store.set("https://baz-cache.invalid/search/k3",
  JSON.stringify({ t: Date.now() - 61 * 60 * 1000, value: { results: [{ title: "dead" }] } }));
const before = produced;
r = await __bazSearch.cached("k3", producer);
ok(!r.cache_hit && produced === before + 1, "expired edge ignored");

// No edge cache (local/dev): falls back to L1 only, no throw
__bazSearch.setEdgeCache(null); __bazSearch.reset();
r = await __bazSearch.cached("k4", producer);
ok(!r.cache_hit, "no-edge miss ok");
r = await __bazSearch.cached("k4", producer);
ok(r.cache_hit, "no-edge L1 hit ok");

// First results <2.5s: fast deadline 2400ms with slow sources (simulated)
const slow = (ms, v) => () => new Promise((s) => setTimeout(() => s([v]), ms));
const t0 = Date.now();
const run = await __bazSearch.runJobs(
  [slow(200, "a"), slow(5000, "b"), slow(5000, "c"), slow(900, "d")],
  { cap: 12, concurrency: 6, timeoutMs: 1800, deadlineMs: 2400 });
const ms = Date.now() - t0;
ok(ms < 2500, `first results ${ms}ms < 2500ms`);
ok(run.partial && run.lists.flat().includes("a"), "partial results returned at deadline");
console.log(`baz265 edge-cache: ${n}/${n} PASS (simulated first-results ${ms}ms)`);
