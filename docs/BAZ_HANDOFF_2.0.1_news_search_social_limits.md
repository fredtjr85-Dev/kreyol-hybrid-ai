# BAZ 2.0.1/201 — Verified free news/search/social knowledge

Past 2.0.0 `1f61e5d6` + Antigravity app-version bump `74e6862a` (preserved; Worker `/app-version` stays 2.0.0/200 until 2.0.1 APK upload). No merge main, keystore untouched, zero-cost, no key, no scraping/login bypass.

## Wired now
- Haitian direct RSS (headline+summary+link, attribution): AlterPresse, HaitiLibre, VOA Kreyòl, Le Nouvelliste `lenouvelliste.com/feed`, Juno7 `juno7.ht/feed`, Haiti24 `haiti24.net/feed`, Rezo Nòdwès `rezonodwes.com/feed/`, Haitian Times `haitiantimes.com/feed/`, Radio Métropole `metropole.ht/feed/`.
- Faces of Haiti + other no-feed outlets: GDELT DOC 2.0 `domain:` search (keyless, 15-min updates, max 250/query, ~1 req/5s guidance, no SLA; cite GDELT Project). Replaces Google News RSS `site:` queries.
- World RSS registry: UN News Americas/all, France 24, DW, RFI. UN Americas wired in discovery/news; others registry-ready. Publisher terms: feed-depth only, no full-text/redistribution; BBC not wired (business licence/RAG restrictions), UN/Google personal-noncommercial limits noted.
- Social: Mastodon public hashtag timeline (`mastodon.social`, instance rules vary) + Hacker News Algolia (keyless, 10k/hr/IP). Rumor label, never fact alone.
- Deep research: Crossref public pool + OpenAlex keyless (small shared daily budget) metadata; Wikimedia ht/en/Commons (compliant UA, 200/min UA-only, ≤3 concurrent); DuckDuckGo Instant Answers only — NOT ranked web search, sparse Kreyòl/news.
- `/api/integrations` now returns `source_limits` registry.

## Not wired / limits (honest)
- Reddit: unauthenticated `.json` blocked; OAuth + approval, commercial contract. Removed.
- Bluesky: public profiles/feeds keyless, but `searchPosts` needs auth (public host 403). Removed keyless call.
- X: pay-per-use, no free tier for new devs. Facebook/Instagram: App Review, IG hashtag 30 unique/7 days, recent 24h, no username. TikTok Research: approved academic/nonprofit only. All link/search-card only, no scrape.
- YouTube: search link cards keyless; Data API free key optional later, 100 `search.list`/day/project + 10k units other.
- ReliefWeb: free, 1000 calls/day, but pre-approved `appname` required since 2025-11-01 — Fred approval needed before requesting/wiring.
- Google News RSS: personal non-commercial feed-reader terms — remaining generic jobs are headline discovery only; do not build paid/commercial tier on it. Bing RSS likewise discovery only.
- Guardian/NewsAPI/etc.: key required — optional BYOK only, never Fred key serving others.

## Antigravity
Build permanent-signed 2.0.1/201 over 2.0.0, verify diag `app=2.0.1 native loaded=true`, news/search/social/deep cards dated+linked, upload APK, bump `/app-version` to 2.0.1/201, report size/sha256.
Fred device: “Ki nouvèl sou Ayiti jodi a?”, “Sa moun ap di sou Ayiti?”, deep research topic — sources must show name/date/link, social labeled rimè.
