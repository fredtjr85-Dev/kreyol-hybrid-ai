# BAZ 1.9.1/191 handoff — sources, hashtags, cards, regions, Golden Nugget

Branch `feat/baz-native-tts-phase2`, past head `56c5bb8e`. No merge. Keystore untouched.
Worker `/app-version` NOT bumped (still reports 1.8.1/181 at head — 1.9.0 APK not yet
uploaded; bump only after Antigravity uploads the 1.9.1 APK).

## What changed
1. **Faces of Haiti priority + Haitian source tiers** (`cloudflare/src/index.js`):
   `HAITIAN_SOURCES` registry — Tier 1: Faces of Haiti, AlterPresse, HaitiLibre,
   Le Nouvelliste, Le National, AyiboPost, Juno7, Haiti24, Gazette Haiti, Rezo Nodwes,
   Balistrad, VOA Kreyol. Tier 2 diaspora: Haitian Times, Haiti Liberte, Loop Haiti,
   Miami Herald Haiti, South Florida Caribbean News. Tier 3 broadcast: Radio Kiskeya,
   Signal FM, Radio Metropole, TeleCaribes, RTVC. Tier 4 events/culture/sports: FHF,
   Ticket Magazine, Haiti en Folie, PAPJAZZ, Eventbrite Haiti.
   Discovery + connected search run Faces of Haiti first, then a rotating tier-1/2
   subset; score boost Faces +12 / tier1 +8 / tier2 +5. Every card/result carries
   `source_label`, `source_tier`, date, and `rumor_label` ("Rimè/sosyal — poko
   konfime") for social. Dedupe by URL + normalized title. No paywall scrape.
2. **Hashtag recommendations** (Bagay Nèf + Rechèch): full MD seed list, seasonal
   (Jan #SoupJoumou, May #HaitianFlag/#DapoAyiti, Feb–Mar #Kanaval, Nov, Aug),
   topic/region-aware why-shown, follow/mute persisted (`baz_hashtag_follow/mute`)
   and sent to discovery (followed = Pou ou topics, muted = filtered). Tap opens
   Rechèch search.
3. **Dynamic chat cards**: reusable glass card, max 1 per answer, only when type is
   detectable (meteyo/nouvel/evenman/lajan/bib/quiz) and answer ≥60 chars.
   Collapsible, Sove/Pataje/Li tout, skeleton fade-in. Short answers untouched.
4. **Default Haiti + Paramèt Enterè/Rejyon**: region Ayiti (default)/Dyaspora/
   Amerik/Karayib/Kanada/Frans-Ewòp/Mondyal, topic toggles (nouvel, espò,
   mizik/konpa, kilti, legliz, biznis, teknoloji, edikasyon, sante, meteyo),
   manual city, Haiti/local/world mix sliders — persisted `baz_region_prefs`,
   injected into `/api/discovery` + `/api/search` bodies; worker adds region/city/
   topic jobs. Never forces American content by default.
5. **Golden Nugget**: daily "Ti trezo istwa Ayiti" home card, 24 sourced entries,
   no-repeat cycle (`baz_nugget_state`), festive-date themed (Jan 1, May 18,
   Nov 18, Aug 14), expand/voice/save/share, `tradisyon` label where myth
   (Catherine Flon, Bwa Kayiman).
6. **Subtle color tints** (Fred): theme-aware Haiti accents on dynamic cards
   (per-type), Golden Nugget (gold/red), hashtag chips (ble/wouj/amber rotation),
   source/discovery/Rechèch cards (ble-wouj gradient + accent edge). Low-alpha
   backgrounds only; text always inherits theme foreground — AA contrast on
   dark and light themes, no tint-on-tint text.
7. Version 1.9.1/191: app.js APP_VERSION/diag, index.html cache-busters + badge,
   gradle versionCode/Name, build_offline_apk.sh.

## Source verification (2026-12-29)
| Source | Mode | Verified |
|---|---|---|
| Faces of Haiti (facesofhaiti.online) | labeled search source (`site:` via Google/Bing News RSS), priority | Site live (Astro), about/newsletter pages fetched; NO verified public RSS/sitemap path found in search or page — not scraped |
| AlterPresse | RSS `spip.php?page=backend` | Pre-existing in worker; directory confirms RSS available |
| HaitiLibre | RSS `haitilibre.com/rss/flash.xml` | Pre-existing in worker; directory confirms RSS available |
| VOA Kreyol | RSS/API `voanouvel.com/api/...` | Pre-existing in worker |
| All other tier 1–4 outlets | labeled search source (`site:`) | No feed verified this pass — search only, no scrape |

## Gates
Full Java compile vs android.jar + ORT stubs, Java vectors, node 424, python 212,
corpus 10, aapt2 compile+link, node --check, bash -n, diff audit
(app.js 5622 → 5952 lines; 9 changed lines, no mass deletions).

## Antigravity
Build permanent-signed 1.9.1/191 over 1.9.0, verify diag app=1.9.1, home Golden
Nugget + Bagay Nèf hashtags, Paramèt Enterè/Rejyon defaults Ayiti, dynamic card
on a news/weather answer (max 1), tints readable in dark + light theme, upload
APK, then bump worker /app-version to 1.9.1/191.
Fred acceptance: Faces of Haiti labeled first in Bagay Nèf/Rechèch nouvèl,
hashtag tap opens Rechèch, follow/mute sticks, region change sticks after
restart, nugget doesn't repeat next day, chat stays uncluttered.

## Honest limits
- Faces of Haiti has no verified feed — results depend on Google/Bing News
  indexing of facesofhaiti.online; may be sparse some days.
- Hashtag "trending" is seasonal/topic/follow based, not live social velocity
  (no paid/social API). Social items are labeled rumor until confirmed.
- Golden Nugget pool is 24 entries; cycle repeats after ~24 non-festive days.
- Dynamic card summary is extractive from the answer text, not a separate fetch.
