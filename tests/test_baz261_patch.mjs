import assert from "node:assert";
import { createRequire } from "node:module";
const H = createRequire(import.meta.url)("../web/sdk/baz-media-hooks.js");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// rankRecaps tier order: official YT > ESPN video > reputable YT > ESPN report
const items = [
  { title: "Haiti Grenadye report", url: "https://www.espn.com/soccer/report/_/gameId/1", source: "ESPN" },
  { title: "Haiti Grenadye highlights", url: "https://www.youtube.com/watch?v=abc12345", source: "beIN SPORTS" },
  { title: "Haiti Grenadye highlights official", url: "https://youtu.be/xyz98765", source: "FIFA", verified: true },
  { title: "Haiti Grenadye video", url: "https://www.espn.com/video/clip?id=9", source: "ESPN" },
  { title: "dup official", url: "https://www.youtube.com/watch?v=xyz98765&t=3", source: "FIFA" },
];
const r = H.rankRecaps(items, { title: "Haiti Grenadye" });
ok(r.length === 2, "max 2");
ok(r[0]._tier === 0 && r[1]._tier === 1, "official YT then ESPN video");
ok(new Set(r.map(x => x.url)).size === 2, "deduped by yt id");
// relevance within tier + availability demotion
const r2 = H.rankRecaps([
  { title: "other match", url: "https://youtu.be/aaa11111", source: "FIFA" },
  { title: "Haiti Grenadye final", url: "https://youtu.be/bbb22222", source: "FIFA" },
  { title: "Haiti Grenadye blocked", url: "https://youtu.be/ccc33333", source: "FIFA", embeddable: false },
], { title: "Haiti Grenadye" });
ok(r2[0].url.includes("bbb"), "relevance first in tier");
ok(r2[1].url.includes("aaa"), "unavailable demoted below available");
ok(H.rankRecaps([], {}).length === 0 && H.rankRecaps(null).length === 0, "empty safe");
ok(items[0]._tier === undefined, "input not mutated");

// cache TTL per endpoint + stale labeling
const now = 10_000_000;
ok(H.CACHE_TTLS.sports === 5*60e3 && H.CACHE_TTLS.reply === 24*3600e3, "ttl table");
ok(H.cacheStateFor("weather", { t: now - 29*60e3 }, now).state === "fresh", "weather fresh <30m");
const stale = H.cacheStateFor("weather", { t: now - 31*60e3 }, now);
ok(stale.state === "stale" && stale.ttlMs === 30*60e3, "weather stale >30m");
ok(/pa fre/.test(H.staleLabel(stale)) && /31 min/.test(H.staleLabel(stale)), "stale label Kreyol+age");
ok(H.cacheStateFor("sports", { t: now - 6*60e3 }, now).state === "stale", "sports stale >5m");
ok(H.cacheStateFor("nope", { t: now }, now).state === "unknown-endpoint", "unknown endpoint");
ok(H.cacheStateFor("discovery", null, now).state === "none", "none");
ok(H.staleLabel(H.cacheStateFor("discovery", null, now)) === "", "no label when none");

// embed states 0/3/6 + watcher with fake timers
ok(H.embedState(false, 0) === "loading" && H.embedState(false, 2999) === "loading", "loading <3s");
ok(H.embedState(false, 3000) === "slow" && H.embedState(false, 5999) === "slow", "slow 3-6s");
ok(H.embedState(false, 6000) === "fallback", "fallback >=6s");
ok(H.embedState(true, 9000) === "loaded", "loaded wins");
const states = []; const timers = [];
const frame = { dataset: {}, _l: {}, addEventListener(e, f) { this._l[e] = f; }, removeEventListener() {} };
H.embedWatcher(frame, s => states.push(s),
  { set: (f, ms) => { timers.push([f, ms]); return timers.length; }, clear: () => {} });
ok(states.join() === "loading" && timers.map(t => t[1]).join() === "3000,6000", "watcher arms 3s/6s");
timers[0][0](); timers[1][0]();
ok(states.join() === "loading,slow,fallback" && frame.dataset.bazEmbedState === "fallback", "watcher sequence");
const states2 = []; const timers2 = [];
const frame2 = { dataset: {}, _l: {}, addEventListener(e, f) { this._l[e] = f; }, removeEventListener() {} };
H.embedWatcher(frame2, s => states2.push(s),
  { set: (f, ms) => { timers2.push([f, ms]); return 1; }, clear: () => {} });
frame2._l.load(); timers2.forEach(t => t[0]());
ok(states2.join() === "loading,loaded", "load stops slow/fallback");
console.log(`baz261 patch: ${n}/${n} pass`);
