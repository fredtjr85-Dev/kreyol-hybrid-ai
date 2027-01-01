// BAZ master spec contract tests (2026-12-31 spec, no deploy/build).
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };
const workerSrc = readFileSync(new URL("../cloudflare/src/index.js", import.meta.url), "utf8");
const appSrc = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const htmlSrc = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const mainSrc = readFileSync(new URL("../android-app/app/src/main/java/com/baz/creole/MainActivity.java", import.meta.url), "utf8");
const manifestSrc = readFileSync(new URL("../android-app/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const bridge = require("../web/sdk/baz-device-bridge.js");
const registryJson = JSON.parse(readFileSync(new URL("../web/baz_connectors.json", import.meta.url), "utf8"));
const W = await import("../cloudflare/src/index.js");

await t("grounding: current_date, temp, honest line, PM guard", () => {
  assert.ok(workerSrc.includes("current_date="));
  assert.ok(workerSrc.includes("Mwen pa jwenn sous verifye pou sa kounye a"));
  const G = W.__bazGrounding;
  const q = "Kiyès ki Premye Minis Ayiti kounye a?";
  assert.equal(G.isFactualTurn(q), true);
  const src = [{ title: "Alix Didier Fils-Aimé, Premye Minis Ayiti", snippet: "premier ministre" }];
  const fixed = G.guard("Premye Minis la se Ariel Henry.", q, src);
  assert.ok(fixed.text.includes("Alix Didier Fils-Aimé [1]"), fixed.text);
  assert.ok(!/Ariel Henry/.test(fixed.text));
  const none = G.guard("Premye Minis la se Ariel Henry.", q, []);
  assert.equal(none.text, "Mwen pa jwenn sous verifye pou sa kounye a.");
  const invented = G.guard("Jean-Pierre Nassif anonse BazLive Tour #SakPaseBaz", "Ki nouvèl?", src);
  assert.ok(!/Nassif|BazLive|SakPaseBaz/.test(invented.text));
  assert.ok(workerSrc.includes("temperature: factual ? 0.15"), "gemini/groq factual temp");
});

await t("openrouter locked pools, exclusions, mode aliases, verify", async () => {
  const OR = W.__bazOpenRouter;
  assert.deepEqual(OR.preferred.fast_chat, OR.preferred.chat_reasoning);
  assert.deepEqual(OR.preferred.vision_multimodal,
    ["nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free", "openrouter/free"]);
  for (const pool of OR.pools)
    for (const id of OR.preferred[pool])
      assert.ok(!/lightning|liquid/i.test(id), pool + " " + id);
  assert.equal(OR.poolFor("general", "fast"), "fast_chat");
  assert.equal(OR.poolFor("general", "reasoning"), "chat_reasoning");
  assert.deepEqual(W.__bazVoice.ttsPreferred,
    ["fish-audio/s3-pro:free", "fish-audio/s2.1-pro-free:free"]);
  const fake = "sk-or-" + "x".repeat(24);
  const okRes = await W.__bazMaster.verifyOpenRouterKey(fake, async (url, init) => {
    assert.ok(url.includes("openrouter.ai/api/v1/auth/key"));
    assert.equal(init.headers.Authorization, "Bearer " + fake);
    return { ok: true, status: 200, json: async () => ({ data: { label: "t", is_free_tier: true } }) };
  });
  assert.equal(okRes.valid, true);
  assert.ok(!JSON.stringify(okRes).includes(fake), "key never echoed");
  const bad = await W.__bazMaster.verifyOpenRouterKey("nope", async () => { throw new Error("must not call"); });
  assert.equal(bad.valid, false);
  assert.ok(/Kle a pa valid/.test(bad.message_ht));
  assert.ok(appSrc.includes("Konekte · Kle valid"), "verify badge");
  assert.ok(!/sk-or-[A-Za-z0-9_-]{24,}/.test(workerSrc + appSrc + htmlSrc), "OR_KEY_HITS=0");
});

await t("normalizer dual places/loanwords/address/money", () => {
  const N = { dual: (txt, mode) => W.__bazVoice.dualFormatSpeech(txt, "us_florida")[mode] };
  const off = N.dual("Port Saint Lucie, Brooklyn, Little Haiti, Miami, New York, Montréal", "offline");
  for (const w of ["pòt sen lisi", "bwouklin", "litèl ayiti", "miyami", "nouyòk", "monreyal"])
    assert.ok(off.toLowerCase().includes(w), w + " in " + off);
  const on = N.dual("Port Saint Lucie, Brooklyn, Montréal", "online");
  assert.ok(on.includes("<en>Port Saint Lucie</en>") && on.includes("<en>Brooklyn</en>") && on.includes("<fr>Montréal</fr>"), on);
  const loan = N.dual("vibe, used car, job, appointment, iCloud, WhatsApp, schedule", "offline").toLowerCase();
  for (const w of ["vayb", "youzd ka", "djòb", "apwentman", "watsap", "skèdjoul"])
    assert.ok(loan.includes(w), w + " in " + loan);
  assert.ok(N.dual("$3 000", "offline").includes("twa mil dola"));
  const addr = N.dual("682 SE Whitmore Dr, Port Saint Lucie, FL 34984.", "offline").toLowerCase();
  assert.ok(addr.includes("sidès") && addr.includes("twa kat nèf uit kat"), addr);
  assert.ok(N.dual("Southeast", "offline").toLowerCase().includes("sawth"), "Southeast respelled");
});

await t("region lexicon: 15 spec regions, aliases, cap 200", () => {
  const R = { lexicon: W.__bazVoice.regionLexicon, canonical: W.__bazVoice.regionKey };
  const want = ["haiti_west","haiti_north","haiti_south","haiti_artibonite_central",
    "us_florida","us_northeast","us_midwest_south","canada_quebec",
    "europe_france_belgium","caribbean_dr","caribbean_bahamas_tci",
    "caribbean_french_antilles","latam_chile","latam_brazil","latam_mexico"];
  for (const k of want) assert.ok(R.lexicon(k).length >= 8, k);
  assert.equal(R.canonical("paris"), "europe_france_belgium");
  assert.equal(R.canonical("haiti_artibonite"), "haiti_artibonite_central");
  assert.equal(R.canonical("chile"), "latam_chile");
  assert.ok(R.lexicon("us_florida", 500).length <= 200);
});

await t("clean urls, no bing frame, blocked domains, reader, frame-check", async () => {
  const U = W.__bazUrls;
  assert.equal(U.cleanUrl("https://example.com/a?x=1#038;y=2&utm_source=rss"),
    "https://example.com/a?x=1&y=2");
  assert.equal(U.cleanUrl("https://www.bing.com/news/search?q=ayiti"), "");
  const wrapped = "https://www.bing.com/news/apiclick.aspx?url=" +
    encodeURIComponent("https://example.com/story?utm_medium=x");
  assert.equal(U.cleanUrl(wrapped), "https://example.com/story");
  assert.equal(U.frameBlockedDomain("https://www.rezonodwes.com/a"), true);
  assert.equal(U.frameBlockedDomain("https://lenouvelliste.com/a"), true);
  assert.ok(!/bing\.com\/news\/search/.test(workerSrc), "no bing feed jobs");
  const reader = await W.__bazMaster.fetchReaderText("https://rezonodwes.com/a", async () => ({
    ok: true, status: 200,
    text: async () => "<html><head><title>Tit</title></head><body><p>" +
      "Premye paragraf atik la ki long ase pou pase filt la nèt.</p><p>" +
      "Dezyèm paragraf la kontinye istwa a ak plis detay verifye.</p></body></html>",
  }));
  assert.ok(reader.text.includes("Premye paragraf") && reader.frame_blocked === true);
  const priv = await W.__bazMaster.fetchReaderText("http://127.0.0.1/x", async () => ({}));
  assert.equal(priv.error, "url_private");
  assert.ok(/pa otorize/.test(priv.error_ht));
  const fc = await W.__bazMaster.checkFrameable("https://example.com", async () => ({
    headers: { get: (h) => h.toLowerCase() === "x-frame-options" ? "DENY" : null },
  }));
  assert.equal(fc.frameable, false);
  assert.ok(appSrc.includes("/api/reader?url=") && appSrc.includes("bazFrameBlocked"));
});

await t("maps directions OSRM + registry parity + google config", async () => {
  const dir = await W.__bazMaster.fetchDirectionsOSRM(
    { from: { lat: 27.27, lon: -80.35, label: "Port Saint Lucie" },
      to: { lat: 27.53, lon: -80.35, label: "Vero Beach" }, profile: "driving" },
    async (url) => {
      assert.ok(String(url).includes("router.project-osrm.org"));
      return { ok: true, json: async () => ({ routes: [{
        distance: 29000, duration: 1800,
        legs: [{ steps: [{ name: "US-1", distance: 29000, duration: 1800,
          maneuver: { type: "depart" } }] }],
      }] }) };
    });
  assert.equal(dir.distance_m, 29000);
  assert.equal(dir.duration_s, 1800);
  assert.ok(dir.steps.length && !JSON.stringify(dir.steps).includes("-80.35"), "no coords in steps/labels");
  const ids = (list) => list.map((c) => c.id).sort();
  assert.deepEqual(ids(W.__bazMaster.connectors), ids(bridge.CONNECTORS));
  assert.deepEqual(ids(W.__bazMaster.connectors), ids(registryJson.connectors));
  for (const c of registryJson.connectors) {
    for (const k of ["id","name","category","platforms","permissions_required",
                     "auth_type","enabled","privacy_scope"])
      assert.ok(k in c, c.id + " " + k);
    assert.ok(["device","cloud","media","maps","productivity"].includes(c.category));
    assert.ok(["none","oauth_pkce","byok"].includes(c.auth_type));
  }
  assert.equal(W.__bazMaster.googleClientIdDefault,
    "752117290965-euuvpel7enbrh5taojkti7kucrr02dfu.apps.googleusercontent.com");
  assert.ok(workerSrc.includes("com.baz.creole:/oauth2redirect"));
  assert.ok(manifestSrc.includes("android.permission.CAMERA"));
  assert.ok(manifestSrc.includes("android.permission.READ_CALENDAR"));
});

await t("device bridge rationale/session GPS/opt-in", async () => {
  assert.ok(bridge.rationale("gps_location").length > 20);
  const store = {};
  const fakeStorage = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  globalThis.sessionStorage = fakeStorage;
  globalThis.localStorage = fakeStorage;
  assert.equal(bridge.saveSessionCoords({ lat: 0, lon: 0 }), null);
  assert.ok(bridge.saveSessionCoords({ lat: 27.2, lon: -80.3 }));
  assert.ok(bridge.sessionCoords().lat === 27.2);
  const denied = await bridge.requestLocation({ confirm: () => false });
  assert.equal(denied.granted, false);
  assert.ok(/Paramèt/.test(denied.message_ht));
});

await t("client wiring: weather/news/aprann/back/reload/session", () => {
  for (const needle of [
    "data-wx-bg", "wxBgKind", "_bazWxTimer", "openWxDetail",
    "data-dynfilter", "is-paused", "_bazDragged", "dynMatches",
    "data-qcat", "aria-pressed", "bazCelebrationSound", "QUIZ_SOURCES",
    "data-learn", "LEARN_INLINE", "Glise/peze ankò pou sòti nan BAZ", "__bazBack",
    "b269-reload", "Rechaje BAZ", "baz269-connectors", "b269-col-files",
    "baz_session_coords", "__bazWakeResume", "__bazTogglePlayback",
  ]) assert.ok(appSrc.includes(needle), needle);
  assert.ok(!appSrc.includes('localStorage.setItem("baz_last_coords"'), "no retained GPS");
  assert.ok(!mainSrc.includes('putString("coords_json"'), "android no persisted GPS");
  assert.ok(mainSrc.includes("__bazBack") && mainSrc.includes("sessionCoordsJson"));
  assert.ok(htmlSrc.includes("baz-device-bridge.js"));
  assert.ok(!/ayibobo/i.test(appSrc + workerSrc + htmlSrc), "AYIBOBO_HITS=0");
  assert.ok(!/p-rate|P_RATE/.test(appSrc + workerSrc + htmlSrc), "P_RATE_HITS=0");
  assert.ok(workerSrc.includes('APP_VERSION = "2.5.5"') || workerSrc.includes('"2.5.5"'));
});

console.log(`baz-master-spec ${n}/${n} PASS`);
