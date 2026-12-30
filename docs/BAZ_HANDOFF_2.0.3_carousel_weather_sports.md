# BAZ 2.0.3/203 — news carousel, pronunciation, weather, sports, frosted menus

Past 2.0.2 `10b0821a` + Antigravity bump `2fd9cd88` (preserved: worker
`/app-version` stays 2.0.2/202 + Drive link until APK upload). No merge main,
keystore untouched.

## Fred fixes
- **Home news carousel**: expanded sliding feed in initial chat window —
  scroll-snap cards with article thumbnails (RSS media/enclosure/img +
  GDELT socialimage), title, source/date, dots, auto-slide 5s, pause on
  touch, tap = detail (Li l / Eksplike kontèks / Louvri sous / Fèmen),
  X closes for session, hides when chat starts. Slim ticker superseded.
- **Pale ak Baz block removed**: redundant home suggestion gone (composer
  B / search bar is that).
- **Pronunciation (bug21, all 4 normalizer layers + vectors)**:
  Juno7 → "jino sèt" (digit heard); konpa/compas/kompa → "konnpa";
  brand/place audit: HaitiLibre, AlterPresse, Le Nouvelliste, Haitian
  Times, Radio Métropole, Faces of Haiti, VOA, WhatsApp, TikTok,
  MonCash/Natcash, Facebook, YouTube, Grenadiers, Port-au-Prince,
  Cap-Haïtien, Gonaïves, Les Cayes, Saint-Marc, Petit-Goâve,
  Croix-des-Bouquets, Rezo Nodwes.
- **Vent- liaison**: display stays fused (ventde), tts_text respelled so
  Fatiman sounds the /t/: vanteyen, vantde, vanttwa, vantkat, vantsenk,
  vantsis, vantset, vantuit, vantnef. Teste vwa Nimewo feeds digits
  20–29 + "Juno7 pale konpa" through the normalizer.
- **Free weather**: Open-Meteo forecast + geocoding (no key), worker
  `POST /api/weather {city|lat,lon}`, spoken Kreyòl summary, chat intent
  meteyo/weather, carousel weather card, Paramèt vil meteyo.
- **Free sports**: ESPN public scoreboard JSON (no key, best-effort, cite
  ESPN) `POST /api/sports {leagues,teams}` — Grenadye/World Cup, Premier
  League, La Liga, Ligue 1, MLS, Champions, NBA, NFL, MLB, NHL, WNBA;
  team preference floats your teams first; Haitian sports RSS in chat
  intent espò/match/eskò; carousel sports card; Paramèt lig + ekip.
- **Menus unified/frosted**: + upload menu, ... menu, detail, attachment
  bar = translucent backdrop-blur matching chat surface, smaller
  (max 280px), plain line SVG icons (no emoji), same handlers.

## Gates (all run before push)
Full Java compile vs android-35 + ORT 1.20 classes.jar ✅; Java vectors
219/219 leaks 0 ✅; node 438/438 ✅; python 219/219 ✅; corpus 10/10 ✅;
aapt2 compile + link ✅ (placeholder launcher PNG in copied res only —
binary icon not in snapshot, real icon unchanged); node --check +
bash -n ✅. Diff: 11 files, no mass deletions.

## Antigravity
Build permanent-signed 2.0.3/203 from new head over 2.0.2, verify diag
`app=2.0.3 native loaded=true`, upload APK, bump `/app-version` to
2.0.3/203, report size/sha256.
Fred device: carousel slides with thumbnails/tap/X; no Pale block;
Teste vwa Juno7 + konpa + 20–29 liaison; "Ki meteyo jodi a?" reads
weather; "Ki eskò match yo?" reads scores for your leagues/teams;
+ menu frosted/small/plain icons.
