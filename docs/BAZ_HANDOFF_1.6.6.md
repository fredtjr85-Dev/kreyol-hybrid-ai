# BAZ 1.6.6 (166) — Bagay Nouvo v2 + popup freeze fix

Branch: `feat/baz-native-tts-phase2` (no merge). Base: c35abee (Antigravity
/app-version 1.6.5 bump on top of 50dc64b4). Keystore untouched — Muse did
not build/sign/upload any APK.

## Popup freeze fix (1.6.5 bug)
- Bagay Nouvo is NOT a popup/overlay/fixed/floating element. One collapsed
  inline row in normal flow above the composer; user taps to open.
- No auto-expand, no auto-fetch on chat open. Fetch only on tap:
  idle-scheduled, async, 9s abort, cancelled on close. Desktop right panel
  no longer auto-fetches research on load (button opens Bagay Nouvo).
- Renders max 3 compact cards first ("Plis" reveals +3), panel body has its
  own scroll (max-height 38vh) so composer/mic/TTS are never blocked.
- Card UI compact: 1-line title, 1-line summary, source/date, badge,
  small theme-colored Louvri/Sove/Plis konsa/Pa enterese buttons.
  Chips Blag/Devinèt/Quiz/Konte/Devwa compact scroll-x row.
- "BAZ ap pale" bar docked static above composer (safe-area padding kept),
  never overlaps content. Wallpaper waveform = 3 bars only (mic logo intact).

## Bagay Nouvo v2 (Worker `/api/discovery`)
- Wikipedia: 0 in feed (hard drop + count). Deep research only: max 1,
  labeled "Kontèks — Wikipedia"; news/social modes never fetch wiki.
- Freshness gate: date required, <=48h or dropped. Every card: source,
  published_at, badge (Nouvo kounye a / Tandans / Pou ou), why shown
  ("Poukisa m we sa: ...").
- Mix target ~40% news (Google/Bing News RSS HT, AlterPresse, HaitiLibre,
  VOA Kreyòl, GDELT 2d, lokal by location), ~25% trending (Reddit new/day,
  Bluesky, Hacker News, diaspora RSS; velocity+recency-decay score),
  ~35% Pou ou (recent-chat topics + interests). Quotas/caps, no filler:
  empty state "Pa gen nouvo ki vo lapenn kounye a" + Rafrechi.
- Exact Haiti/dyaspora relevance (word-boundary Ayiti/Haiti/Haitian/place
  names or trusted Haiti source) — fuzzy Ayiti~Ayittey/Ayite matches dropped.
- Dedupe/cluster same story across sources (title-token similarity),
  cluster_sources listed on the card.
- Ranking: recency decay + kind/velocity + interest/recent match + Haiti
  relevance - dismissed (title/topic/source). Pa enterese trains down
  topic+source; Plis konsa/Sove train interests (on-device).
- Privacy: interest profile + recent-chat topic keywords derived and kept
  on-device; only short topic strings sent. Paramèt: "Sa BAZ konnen sou
  enterè mwen", pause personalization, Efase enterè mwen yo.
- Response includes counts {news_raw, trending_raw, pouou_raw,
  wiki_dropped, stale_or_undated_dropped, irrelevant_dropped,
  dismissed_dropped, clustered, returned, by_kind}, wikipedia: 0.
- Stale cache (localStorage) shown labeled with age while refreshing.

## Version
- versionCode 166 / versionName 1.6.6 (build.gradle.kts, build_offline_apk.sh
  -> baz-v1.6.6-offline.apk, web APP_VERSION, cache-bust ?v=1.6.6).
- Worker CURRENT_APP_VERSION stays 1.6.5/165 with the uploaded 1.6.5 APK URL
  until Antigravity builds/uploads 1.6.6 permanent-signed, installs over
  1.6.5, then bumps /app-version to 1.6.6/166.

## Antigravity next
1. Build permanent-signed 1.6.6 (same keystore), install over 1.6.5.
2. Device test: open chat, wait 60s — nothing pops/hovers/freezes;
   scroll/type/tap B respond. Tap Bagay nouvo: max 3 compact cards,
   0 Wikipedia, dated today/recent, Pou ou from recent chats/interests,
   Poukisa makes sense, Pa enterese changes next feed.
3. Upload APK, bump Worker /app-version to 1.6.6/166.
