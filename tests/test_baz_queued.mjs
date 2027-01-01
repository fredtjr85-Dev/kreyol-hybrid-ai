// Queued (reconciled onto 4a9c692): RSS swaps + L'union Suite, local stack.
import assert from "node:assert";
import { readFileSync } from "node:fs";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const W = await import("../cloudflare/src/index.js");
const worker = readFileSync(new URL("../cloudflare/src/index.js", import.meta.url), "utf8");
const app = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
t("rss swaps, haitian times kept, lunionsuite added", () => {
  assert.ok(worker.includes('feed: "https://haitiantimes.com/feed/"'));
  assert.ok(worker.includes('feed: "https://vantbefinfo.com/feed/"'));
  assert.ok(worker.includes('feed: "https://www.rhinews.com/feed/"'));
  assert.ok(!worker.toLowerCase().includes("haiti24"));
  assert.ok(worker.includes('feed: "https://www.lunionsuite.com/feed/"'));
  assert.ok(worker.includes('topics: "kilti lavi mòd nouvel dyaspora"'));
  assert.equal(W.__bazUrls.cleanUrl("https://www.lunionsuite.com/x/?fbclid=abc&utm_source=rss"), "https://www.lunionsuite.com/x/");
});
t("local endpoints + policy hints + env hooks", () => {
  for (const p of ["/api/local/context", "/api/local/places", "/api/local/autocomplete"])
    assert.ok(worker.includes(p), p);
  assert.ok(worker.includes("LOCAL_POLICY_HINTS"));
  for (const k of ["TAVILY_API_KEY", "EXA_API_KEY", "BRIGHTDATA_API_KEY", "OPENROUTESERVICE_API_KEY"])
    assert.ok(worker.includes(k), k);
});
t("app-version held 2.5.5/255", () => {
  assert.ok(worker.includes('CURRENT_APP_VERSION = "2.5.5"'));
  assert.ok(worker.includes("CURRENT_APP_VERSION_CODE = 255"));
});
t("lunion suite facebook verified external card, no scrape/iframe", () => {
  assert.ok(app.includes("L'union Suite — Facebook"));
  assert.ok(app.includes("Sous sosyal verifye · Louvri nan Facebook ↗"));
  assert.ok(app.includes('url:"https://www.facebook.com/share/1ABNCjv1nY/"'));
  assert.ok(!app.includes("1ABNCjv1nY/?"));
  assert.ok(app.includes("data-baz-external-social") && app.includes("bazExternalOnly"));
  assert.ok(worker.includes("EXTERNAL_ONLY_DOMAINS") && worker.includes("external_only_social"));
});
console.log(`baz-queued ${n}/${n}`);
