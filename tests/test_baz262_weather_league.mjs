import assert from "node:assert";
import worker from "../cloudflare/src/index.js";
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
let calls = [];
const forecast = { current: { temperature_2m: 27, apparent_temperature: 29, relative_humidity_2m: 70, weather_code: 1, wind_speed_10m: 10 },
  daily: { time: ["2026-12-31"], weather_code: [1], temperature_2m_max: [30], temperature_2m_min: [24], precipitation_probability_max: [10] } };
const ev = (home, away) => ({ date: "2026-12-31T00:00Z", status: { type: { state: "post", detail: "FT" } },
  competitions: [{ competitors: [
    { homeAway: "home", score: "2", team: { displayName: home } },
    { homeAway: "away", score: "1", team: { displayName: away } }] }],
  links: [{ href: "https://www.espn.com/x" }] });
globalThis.fetch = async (url) => {
  calls.push(String(url));
  const u = String(url);
  const body = u.includes("geocoding-api") ? { results: [] }
    : u.includes("api.open-meteo.com") ? forecast
    : u.includes("soccer/fifa.world") ? { leagues: [{ name: "FIFA World Cup" }], events: [ev("Spain", "Argentina"), ev("Haiti", "France")] }
    : {};
  return { ok: true, json: async () => body };
};
const call = async (path, body) => {
  const r = await worker.fetch(new Request("https://baz.test" + path,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), {});
  return { status: r.status, body: await r.json() };
};

// weather: no coords + no place -> choose-location, no upstream fetch, no Potoprens
calls = [];
let r = await call("/api/weather", {});
ok(r.status === 400 && r.body.needs_location === true, "no coords -> 400 choose_location");
ok(calls.length === 0, "no upstream fetch without coords/place");
ok(!JSON.stringify(r.body).includes("toprens") && !r.body.current, "0,0 never labeled Potoprens");
// explicit 0,0 sentinel same
calls = [];
r = await call("/api/weather", { lat: 0, lon: 0, city: "" });
ok(r.body.needs_location === true && calls.length === 0, "explicit 0,0 rejected as missing");
// null coords (Number(null)===0 bug) same
r = await call("/api/weather", { lat: null, lon: null });
ok(r.body.needs_location === true, "null coords not coerced to 0,0");
// unknown city: geocode fails -> choose-location, not Potoprens fallback
r = await call("/api/weather", { city: "NowherevilleXYZ" });
ok(r.body.needs_location === true && !JSON.stringify(r.body).includes("toprens"), "geocode miss -> choose location");
// device coords, no city -> honest device label, forecast at those coords
calls = [];
r = await call("/api/weather", { lat: 27.27, lon: -80.33 });
ok(r.status === 200 && r.body.place === "Kote w ye a" && r.body.current.temp_c === 27, "device coords labeled honestly");
ok(calls[0].includes("latitude=27.27") && calls[0].includes("longitude=-80.33"), "forecast uses device coords");

// sports: Grenadye alias tags per event at source
r = await call("/api/sports", { leagues: ["foutbòl Ayiti / Grenadye"] });
const spain = r.body.games.find(g => g.home.name === "Spain");
const haiti = r.body.games.find(g => g.home.name === "Haiti");
ok(spain && spain.league === "Foutbòl Entènasyonal" && spain.competition === "Foutbòl Entènasyonal", "Spain-Argentina not Grenadye");
ok(haiti && haiti.league === "Foutbòl Ayiti / Grenadye", "Haiti match earns Grenadye");
ok(!/Grenadye: Argentina|Grenadye: Spain/.test(r.body.spoken), "spoken tag fixed at source");
// duplicate paths (alias + Koup di Monn) deduped, no double games
calls = [];
r = await call("/api/sports", { leagues: ["foutbòl Ayiti / Grenadye", "Koup di Monn"] });
ok(r.body.games.length === 2 && calls.filter(u => u.includes("fifa.world")).length === 1, "same path fetched once");
console.log(`baz262 weather/league: ${n}/${n} pass`);
