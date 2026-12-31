// BAZ 2.5.17: KV search cache L2 (workers.dev-safe; Cache API inert
// there). Fake KV enforces expirationTtl >= 60 and records writes so
// write-limit guards are provable. No deploy -- harness only.
import assert from "node:assert";
const { __bazSearch } = await import("../cloudflare/src/index.js");
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

function fakeKv() {
  const store = new Map(); const writes = [];
  return { store, writes,
    async get(k, opts) { const v = store.get(k); if (!v) return null;
      return opts && opts.type === "json" ? JSON.parse(v.body) : v.body; },
    async put(k, body, opts) {
      if (!opts || !(opts.expirationTtl >= 60))
        throw new Error("KV expirationTtl must be >= 60");
      writes.push({ k, expirationTtl: opts.expirationTtl });
      store.set(k, { body, expirationTtl: opts.expirationTtl }); } };
}
const tick = () => new Promise((s) => setTimeout(s, 20));
const key = __bazSearch.cacheKey("Nouvèl Ayiti", "tout",
  { region: "Ayiti", city: "Pòtoprens", lang: "ht" });

// 1. Hashed key: sha256 hex, prefixed, deterministic, normalized input
const hk1 = await __bazSearch.kvKey(key);
const hk2 = await __bazSearch.kvKey(__bazSearch.cacheKey(
  "  nouvel   AYITI ", "Tout", { region: "ayiti", city: "potoprens", language: "HT" }));
ok(/^search:v1:[0-9a-f]{64}$/.test(hk1), `kv key hashed: ${hk1}`);
ok(hk1 === hk2, "normalized variants share one KV key");
ok(hk1 !== await __bazSearch.kvKey(
  __bazSearch.cacheKey("nouvel ayiti", "videyo", { region: "ayiti", lang: "ht" })),
  "tab separates KV entries");
ok(hk1 !== await __bazSearch.kvKey(
  __bazSearch.cacheKey("nouvel ayiti", "tout", { region: "ayiti", lang: "fr" })),
  "lang separates KV entries");
ok(__bazSearch.kvTtlS === 900, "KV TTL 900s");

// 2. Miss -> produce -> KV write TTL900; isolate reset -> KV hit, 0 upstream
const kv = fakeKv();
__bazSearch.setKv(kv); __bazSearch.setEdgeCache(null); __bazSearch.reset();
let produced = 0;
const producer = async () => { produced++;
  return { results: [{ title: "a" }, { title: "b" }, { title: "c" }], metrics: {} }; };
let r = await __bazSearch.cached(key, producer);
ok(!r.cache_hit && r.cache_layer === "miss" && produced === 1, "first miss produces");
await tick();
ok(kv.writes.length === 1 && kv.writes[0].expirationTtl === 900
   && kv.writes[0].k === hk1, "one KV write, TTL 900, hashed key");
ok(__bazSearch.kvStats.puts === 1 && __bazSearch.kvStats.putErrors === 0,
   "put counted, no error");
__bazSearch.reset(); // new isolate: L1 gone, KV survives
r = await __bazSearch.cached(key, producer);
ok(r.cache_hit && r.cache_layer === "kv" && produced === 1,
   "KV hit after isolate reset, producer not re-run");
ok(__bazSearch.kvStats.getHits === 1, "kv get hit counted (diag source=kv)");

// 3. SWR: entry aged 13m (inside 900s TTL, past 12m) served stale +
//    background revalidate rewrites KV; fresh entry does not rewrite.
const t0 = Date.now();
await kv.put(hk1, JSON.stringify({ t: t0 - 13 * 60 * 1000,
  value: { results: [{ title: "old" }], metrics: {} } }), { expirationTtl: 900 });
__bazSearch.reset(); produced = 0;
const writesBefore = kv.writes.length;
r = await __bazSearch.cached(key, producer, t0);
ok(r.cache_hit && r.cache_stale && r.cache_layer === "kv"
   && r.value.results[0].title === "old", "SWR serves stale KV entry immediately");
await tick();
ok(produced === 1 && kv.writes.length === writesBefore + 1,
   "SWR background revalidate rewrote KV once");
__bazSearch.reset();
r = await __bazSearch.cached(key, producer, t0);
await tick();
ok(r.cache_hit && !r.cache_stale && produced === 1, "fresh KV entry: no revalidate");

// 4. Write-limit guards: empty and thin-partial never written to KV
const kv2 = fakeKv(); __bazSearch.setKv(kv2); __bazSearch.reset();
let emptyRuns = 0;
const emptyProducer = async () => { emptyRuns++; return { results: [], metrics: {} }; };
r = await __bazSearch.cached(key + "|e", emptyProducer); await tick();
ok(kv2.writes.length === 0 && __bazSearch.kvStats.skippedEmpty >= 1,
   "empty result: zero KV writes");
__bazSearch.reset();
r = await __bazSearch.cached(key + "|e", emptyProducer);
ok(emptyRuns === 2 && !r.cache_hit, "empty result not pinned in L1 either");
const thinProducer = async () => ({ results: [{ title: "only" }],
  metrics: { partial: true } });
r = await __bazSearch.cached(key + "|t", thinProducer); await tick();
ok(kv2.writes.length === 0 && __bazSearch.kvStats.skippedThin === 1,
   "thin partial (<3): zero KV writes");
const fatPartial = async () => ({ results: [{}, {}, {}], metrics: { partial: true } });
r = await __bazSearch.cached(key + "|f", fatPartial); await tick();
ok(kv2.writes.length === 1, "populated partial (>=3) is cached");

// 5. KV errors surfaced in stats, search still works (miss path)
__bazSearch.setKv({ async get() { throw new Error("kv get boom"); },
  async put() { throw new Error("kv put boom"); } });
__bazSearch.reset(); produced = 0;
r = await __bazSearch.cached(key, producer); await tick();
ok(!r.cache_hit && produced === 1, "KV failure degrades to producer, no crash");
ok(__bazSearch.kvStats.getErrors === 1 && __bazSearch.kvStats.putErrors === 1
   && /boom/.test(__bazSearch.kvStats.lastError), "kv errors in diag stats");

// 6. Edge dormant when edgeEnabled=false (workers.dev): edge never read
let edgeReads = 0;
__bazSearch.setKv(fakeKv());
__bazSearch.setEdgeCache({ async match() { edgeReads++; return undefined; },
  async put() { edgeReads++; } });
__bazSearch.reset(); produced = 0;
r = await __bazSearch.cached(key, producer, Date.now(), null, { edgeEnabled: false });
await tick();
ok(edgeReads === 0, "edge cache dormant on workers.dev (0 reads/writes)");
// ...and still functional when enabled (custom domain path preserved)
__bazSearch.reset();
r = await __bazSearch.cached(key + "|edge", producer, Date.now(), null, { edgeEnabled: true });
await tick();
ok(edgeReads > 0, "edge cache active when custom-domain enabled");

console.log(`baz267 kv-cache: ${n}/${n} PASS`);
