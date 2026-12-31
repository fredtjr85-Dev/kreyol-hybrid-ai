import assert from "node:assert";
import { createRequire } from "node:module";
const H = createRequire(import.meta.url)("../web/sdk/baz-media-hooks.js");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// cache: none / fresh / stale with timestamp preserved
ok(H.cacheState(null, 1000, 500).state === "none", "cache none");
ok(H.cacheState({ t: 900 }, 1000, 500).state === "fresh", "cache fresh");
const stale = H.cacheState({ t: 100 }, 1000, 500);
ok(stale.state === "stale" && stale.ageMs === 900 && stale.at === 100, "cache stale+age");
// embed blocked: only after timeout without load
ok(H.embedBlocked(false, 5999) === false, "embed not yet blocked");
ok(H.embedBlocked(false, 6000) === true, "embed blocked at 6s");
ok(H.embedBlocked(true, 99999) === false, "loaded embed never blocked");
// sports ranking: my teams first, then date; mine flag set, input not mutated
const games = [
  { date: "2026-01-01", home: { name: "A" }, away: { name: "B" } },
  { date: "2026-01-03", home: { name: "Haiti" }, away: { name: "C" } },
  { date: "2026-01-02", home: { name: "D" }, away: { name: "E" } }];
const ranked = H.rankSports(games, ["haiti"]);
ok(ranked[0].home.name === "Haiti" && ranked[0].mine === true, "my team first");
ok(ranked[1].date === "2026-01-01" && ranked[2].date === "2026-01-02", "then date order");
ok(games[1].mine === undefined, "input not mutated");
ok(H.rankSports(games, [])[0].date === "2026-01-01", "no teams = date order");
console.log(`baz260 hooks: ${n}/${n} pass`);
