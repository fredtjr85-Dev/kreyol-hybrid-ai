# BAZ 2.5.11/261 — technical patch (function only, no build)

Base: `b0767d7d` (docs 2.5.10) on `feat/baz-mockups-exact-ui`.
No APK build, no `/app-version` bump, no Treg, no merge main, no styling
(Antigravity styles `.baz261-*`).

## rankRecaps (`web/sdk/baz-media-hooks.js`)
Tier order: 0 official YouTube (verified/official flag or official
league/federation source) > 1 ESPN video > 2 YouTube (reputable first by
relevance; any YouTube above text report) > 3 ESPN report > 4 other.
Within tier: available (url present, `embeddable/available !== false`)
before unavailable, then title-token relevance vs match title, then
original order. Dedupe by YouTube id / normalized URL / normalized title.
Max 2. Input not mutated; results annotated `_tier/_relevance/_available`.
App wiring: recap tap fetches Videyo + Tout search, merges, ranks, and
opens BOTH in one in-app frame wrap (`.baz261-recaps`, YouTube nocookie
embed or sandboxed webframe, explicit Louvri deyò link). Fixes 2.5.9 flaw
where only `items[0]` opened.

## Client cache TTLs enforced + stale labeling
`CACHE_TTLS`: discovery 30m, weather 30m, sports 5m, search 15m,
reply 24h, ttsAudio 7d. `cacheStateFor(endpoint, entry, now)` +
`staleLabel()` (Kreyòl, with age).
Wired: reply cache entries now carry `t`, `_cacheGet` returns null past
24h; weather + discovery cached paint appends `.baz261-stale` label when
stale (data still shown, never presented as fresh). Sports/search/TTS
TTL constants + helpers exposed for Antigravity wiring; no sports/search
client cache exists yet to enforce on (honest).

## Embed state hooks 0s/3s/6s
`embedState(loaded, ms)`: loading <3s, slow 3–6s, fallback ≥6s, loaded
wins. `embedWatcher(frame, onState, timers?)` fires loading at 0s, slow
at 3s, fallback at 6s, loaded on load (cancels timers), sets
`frame.dataset.bazEmbedState`, returns cancel(). App MutationObserver
now uses it; fallback note (`.baz261-embed-fallback`) inserted once at 6s,
frame kept so late load still shows.

## Tests / gates
- `tests/test_baz261_patch.mjs`: 22/22 (tier order, dedupe, relevance,
  availability demotion, TTL table, fresh/stale per endpoint, stale label,
  embed states, watcher fake-timer sequence, load cancels).
- `tests/test_baz260_hooks.mjs`: 10/10. Node vectors 526/526, Python
  263/263, corpus 10/10, STT decrypt 6/6. Ayibobo 0. `node --check` OK.
- Java/aapt2 unchanged this pass — Antigravity harness pending (263/263
  expected). Device behavior pending Fred/Antigravity.

## Works / partial / missing
Works: rankRecaps + both-open frame, TTL helpers + reply enforcement +
weather/discovery stale labels, embed watcher states.
Partial: sports/search/TTS-audio TTL enforcement (helpers ready, no client
cache sites yet); official-channel detection is source-name/flag based
(search API gives no verified flag today).
Missing: styling (Antigravity lane), APK/device proof (held).
