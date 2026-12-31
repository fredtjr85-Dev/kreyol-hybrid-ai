// BAZ 2.5.16: edge-cache miss/miss root cause + synthetic GET key harness.
// Fake caches.default enforces Cloudflare rules: put GET-only (throws
// otherwise), Vary:* throws, Set-Cookie never stored, Cache-Control
// max-age honored. workers.dev inertness simulated separately.
import assert from "node:assert";
const { __bazSearch } = await import("../cloudflare/src/index.js");
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

function cfFakeCache() {
  const store = new Map();
  return { store,
    async match(req) { const v = store.get(req.url); return v ? new Response(v.body, { headers: v.headers }) : undefined; },
    async put(req, res) {
      if (req.method !== "GET") throw new Error("cache.put: method other than GET");
      if ((res.headers.get("vary") || "").trim() === "*") throw new Error("cache.put: Vary *");
      if (res.headers.has("set-cookie")) return; // silently not stored
      store.set(req.url, { body: await res.text(),
        headers: Object.fromEntries(res.headers.entries()) });
    } };
}

// 1. Normalized key: query+tab+region+city+lang, folded
const k1 = __bazSearch.cacheKey("  Nouvèl   AYITI ", "Tout", { region: "Ayiti", city: "Pòtoprens", lang: "HT" });
const k2 = __bazSearch.cacheKey("nouvel ayiti", "tout", { region: "ayiti", city: "potoprens", language: "ht" });
ok(k1 === k2, `normalized keys equal: ${k1} == ${k2}`);
ok(k1.split("|").length === 5, "key has q|tab|region|city|lang");
ok(__bazSearch.cacheKey("ayiti", "tout", {}) !== __bazSearch.cacheKey("ayiti", "videyo", {}), "tab separates entries");
ok(__bazSearch.cacheKey("ayiti", "tout", { lang: "fr" }) !== __bazSearch.cacheKey("ayiti", "tout", {}), "lang separates entries");

// 2. Synthetic GET key URL carries normalized params
const req = __bazSearch.edgeKey(k1);
ok(req.method === "GET", "edge key is synthetic GET (POST never passed to put/match)");
const u = new URL(req.url);
ok(u.searchParams.get("q") === "nouvel ayiti" && u.searchParams.get("tab") === "tout"
   && u.searchParams.get("region") === "ayiti" && u.searchParams.get("lang") === "ht",
   "key URL params normalized");

// 3. put/match roundtrip under CF rules + TTL 15m + clean headers
const fake = cfFakeCache();
__bazSearch.setEdgeCache(fake); __bazSearch.reset();
let produced = 0;
const producer = async () => { produced++; return { results: [{ title: "x" }], metrics: {} }; };
let r = await __bazSearch.cached(k1, producer);
ok(!r.cache_hit && r.cache_layer === "miss" && produced === 1, "first miss produces, layer=miss");
await new Promise((s) => setTimeout(s, 20));
ok(fake.store.size === 1, "edge put stored under CF rules");
const stored = [...fake.store.values()][0];
ok(stored.headers["cache-control"] === "public, max-age=900", "TTL 15m (max-age=900)");
ok(!("set-cookie" in stored.headers) && !("vary" in stored.headers), "no Set-Cookie/Vary on put response");
ok(__bazSearch.edgeStats.puts === 1 && __bazSearch.edgeStats.putErrors === 0, "put counted, no error");

// 4. New isolate (L1 reset): edge hit, layer=edge, 0 upstream
__bazSearch.reset();
r = await __bazSearch.cached(k1, producer);
ok(r.cache_hit && r.cache_layer === "edge" && produced === 1, "edge hit after isolate reset");
ok(__bazSearch.edgeStats.getHits === 1, "get hit counted");

// 5. Put errors surfaced, never swallowed
__bazSearch.setEdgeCache({ async match() { return undefined; },
  async put() { throw new Error("simulated put failure"); } });
__bazSearch.reset();
const putOk = await __bazSearch.edgePut(k1, { t: Date.now(), value: { results: [] } }, null);
ok(putOk === false && __bazSearch.edgeStats.putErrors === 1
   && /simulated/.test(__bazSearch.edgeStats.lastError), "put error in stats/diag, not swallowed");

// 6. workers.dev inertness (root cause): put resolves, stores nothing,
//    next isolate misses again -- exactly the live F,F pattern.
__bazSearch.setEdgeCache({ async match() { return undefined; }, async put() { /* inert */ } });
__bazSearch.reset(); produced = 0;
r = await __bazSearch.cached(k1, producer);
await new Promise((s) => setTimeout(s, 20));
__bazSearch.reset(); // new isolate
r = await __bazSearch.cached(k1, producer);
ok(!r.cache_hit && produced === 2, "workers.dev inert cache reproduces miss/miss");

console.log(`baz266 edge-diag: ${n}/${n} PASS`);
