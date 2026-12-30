# BAZ 2.0.2/202 — + new chat, sliding ticker, Paramèt declutter, subtle wake, news read aloud

Past 2.0.1 `80996f10`. No merge main, keystore untouched. Worker `/app-version` stays 2.0.0/200 until Antigravity uploads APK (prior pattern).

## Fred fixes
- **+ Nouvo konvèsasyon always visible** in top bar (hamburger | BAZ | + | ...). Removed from ... overflow menu; same `clear-chat-btn` handler/Ctrl+N.
- **Bagay = sliding ticker**, not static cards: one slim bar above composer, home only, rotates Nouvèl/Tandans/Pou ou + one Quiz every 6.5s with slide animation. Tap opens detail (snippet, source/date, 🔊 Li l, Eksplike kontèks, Louvri sous, Fèmen). Quiz answer → feedback → auto-close/move-on in 1.8s. X closes for session. Auto-disappears after one full cycle or when chat starts. Pauses on touch/focus/detail. Static Bagay Nèf/discovery/hashtag/nugget blocks hidden (superseded).
- **Quiz/trivia move-on** also in discovery game mount: answers disable, Yon lòt/Fèmen appear, card auto-clears in 6s.
- **Paramèt declutter**: every group is a collapsible section (Lang & Vwa open first, rest closed), search box filters/opens matching sections, tabs Jeneral/Konektè/Avanse. No setting removed; all IDs/handlers preserved inside details.
- **Wake subtle**: soft chime (gain 0.035, lower notes), silent arm (no flash/chime on enable), wake opens mic and waits; no instruction in 5.5s → mic closes quietly, no "pale ankò" fallback recording, no repeat chime/prompt; wake listener rearms silently until called again. Manual native STT no-answer also quiet-closes at 5.5s.
- **News read aloud, faithful**: worker news prompt = spoken briefing "Men tit nouvèl yo", 4–6 numbered headlines, source+date first, headline faithful (translated without changing meaning), context only from RSS snippet, "Sa sa vle di:" analysis separated from facts, cross-source agreement/disagreement, rumor labeled, no invented facts, URLs only in Sources list. `tts_text` = full briefing (URLs stripped, ~1800 chars sentence cap) so Fatiman reads headlines, not a 420-char teaser. If every LLM fails, deterministic RSS fallback reads headlines+snippets with attribution as published.

## Antigravity
Build permanent-signed 2.0.2/202 from new head over 2.0.1, verify diag `app=2.0.2 native loaded=true`, upload APK, bump `/app-version` to 2.0.2/202, report size/sha256.
Fred device: + visible without menu; ticker slides/tap/X/auto-gone, quiz moves on; Paramèt sections/search; Hey Baz soft chime → silence → quiet close, no repeat; "Li nouvèl sou Ayiti pou mwen" reads headlines with source/context.
