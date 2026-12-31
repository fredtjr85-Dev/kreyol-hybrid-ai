# BAZ 2.5.13/263 — Link audit, blocked sources removed (function only)
Order doc BAZ-LINK-AUDIT-REMOVE-BLOCKED.md not in repo/workspace; implemented from Fred's named requirements. No build, no deploy (held), /app-version stays 2.5.5/255, no merge main, Treg held.

## Removed at source
- Reddit search link + social card (web/app.js) -> SoundCloud search card; hashtag collection reader -> Hacker News Algolia.
- Bing News RSS `site:` proxy job for X/Facebook/Instagram/TikTok (worker) -> GDELT.
- Blocked-platform names from intent regex, _sourceMeta social regex, SOURCE_LIMITS registry (incl. ReliefWeb unwired entry).
- Haiti24 direct feed (verified HTTP 403, 2026-12-31) -> search-only mode.
- Zero blocked references: `grep -rniE 'reddit|bluesky|bsky.app|facebook.com|instagram.com|tiktok.com|reliefweb' web cloudflare/src android-app` = 0 hits. (TTS pronunciation respellings of platform names remain in lexicon — not sources/links.)

## Audit table (verified 2026-12-31 from VM, safe rate)
| Source | Mode | Status |
|---|---|---|
| AlterPresse, Rezo Nodwes, Haitian Times, Radio Metropole RSS | RSS | 200 active |
| HaitiLibre, Le Nouvelliste, Juno7 RSS | RSS | 200 after redirect |
| VOA Kreyol API | API | 200 |
| Haiti24 feed | RSS | 403 -> removed, search-only |
| UN News Americas, DW RSS | RSS | 200 |
| France24, RFI RSS | RSS | timeout from VM; kept, health auto-hide covers |
| Mastodon hashtag API, HN Algolia API | API | 200, rumor-labeled |
| YouTube oEmbed, SoundCloud oEmbed | oEmbed | 200 |
| DuckDuckGo Instant, Wikimedia Commons, Crossref | API | 200 |
| GDELT, OpenAlex | API | 429 throttled (known, ~1req/5s GDELT) |
| Open-Meteo, ESPN site API | API | 200 |
| Google/Bing News RSS | RSS discovery | headline-only, non-commercial terms noted |
| Search-mode Haitian outlets (Faces of Haiti etc.) | GDELT domain search | never scraped |

## Health auto-hide
Worker `_srcHealth`: 3 consecutive failures on a host auto-hide it 15 min (no fetch/no card), then one probe; success resets. Applied in `_fetchRss` (all RSS/discovery). Exported `__bazSourceHealth` for tests.

## Gates
baz263 8/8, baz262 12/12, baz261 22/22, hooks 10/10, STT 6/6, node vectors 526/526, python 263/263, corpus 10/10, Ayibobo 0, syntax OK. Java/aapt2 unchanged — Antigravity harness pending (263/263 expected).

## Antigravity pass-off (after Fred approval)
Pull head below, style SoundCloud card class `.sc` if needed, permanent-signed in-place 2.5.13/263 only after Fred screenshot/device approval; worker deploy + /app-version/Treg still held until Fred OK.
