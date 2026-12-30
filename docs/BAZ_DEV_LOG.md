# BAZ dev / bug log
- 2.0.5/205 (2026-12-30): own lean Kreyòl STT engine (web/sdk/kreyol-stt.js) — own VAD/decrypt/gibberish/stride, no bundled whisper-small-ht/Voxtral/Silero; Correct & Save phrases; blueprint prompt/hotwords. Limits: acoustic still Android ht + Groq ht.
- 2.0.4/204 (2026-12-29): barge-in pause/resume same sentence, sustained wake/VAD thresholds, on-device consent speaker profile + relevance/echo gate, Kontinye chip. Limits: mel+pitch not security ID, native STT no PCM, sentence granularity.
- 2.0.1/201 (2026-12-29): verified free news/search/social stack; direct Haitian RSS, GDELT domain, UN Americas, Mastodon/HN, Crossref/OpenAlex; Reddit/Bluesky keyless removed (auth/blocked); source_limits registry.
- 2.0.0/200 (2026-12-29): device assistant bridge + consent, integrations registry, structured STT sense gate, thumbs learning, on-device dev log. Known limits: dial/SMS compose-only (Android), assistant role needs system grant, translate link-only (no paid key).
- 1.9.2/192: declutter top bar, transcribing button removed.
- 1.9.1/191: Haitian source tiers, hashtags, Golden Nugget, card tints.
- 1.9.0/190: Bagay Nèf, Rechèch tabs, multilingual read-original, theme-save fix.
- 1.8.1/181: STT quality/mic gain/gibberish reject, Bagay Nouvo shelved.
- 1.8.0/180: money numbers, STT generation fix, long article.
- 1.7.0/170: vent- numbers. 1.6.9: lexicon/timings. 1.6.8: STT speed native-first.
- Gates permanent: full Java compile, aapt2, vectors (docs/PRE_PUSH_CHECKLIST.md). In-app log: Paramèt > Log devlopman / bug.

## 2.0.2 (2026-12-29)
- + new chat always visible; Bagay sliding ticker (tap/X/auto-disappear, quiz move-on); Paramèt grouped collapsible + search; wake soft chime + 5.5s quiet no-answer close, no fallback loop; news spoken briefing faithful to RSS + deterministic RSS fallback.
- 2.0.3/203: home news carousel thumbnails, Pale block removed, Juno7/konpa/brand pronunciation + vent- liaison (bug21), Open-Meteo weather, ESPN sports scores prefs, frosted unified menus.
