# BAZ 2.5.20/270 — OpenRouter smart switching (BYOK, free-only)

## Honest zero-cost model
OpenRouter free models (`:free` + `openrouter/free` router) cost $0/token
but still require an API key and are rate-limited: 20/min, 50/day
(1,000/day after $10 lifetime credits). Per app-security law Fred's key
never serves other users: NO env/shared key path exists. Each user pastes
their own key in Paramèt; it stays on-device (localStorage), rides one
per-request header, is never stored/logged by the Worker. No key = existing
Gemini → Groq → DuckDuckGo free chain, unchanged.

## Smart switching
- Live catalog `GET https://openrouter.ai/api/v1/models`, cached 6h
  (isolate + KV), so roster stays updated as free models change.
- Filter: prompt=0 AND completion=0, text output, not expired, no music gen.
- Task classify: code / reasoning / long / fast / general (Kreyòl+EN keywords).
- Rank: benchmarks (intelligence/coding/multilingual when present), context,
  size, tools, vision, recency + task heuristics.
- Request: `models` fallback array top-3 ranked + `openrouter/free` safety
  net; provider sort latency (fast) / throughput, allow_fallbacks,
  data_collection=deny, max_price prompt=0 completion=0 (hard $0 cap).
- Modes in Paramèt: Otomatik / Vitès / Kòd / Rezonman / Rapò long / Fèmen.
- Wired into /api/chat and /api/chat/stream; any OpenRouter failure
  (429 quota, 401 key, timeout) falls back to Gemini/Groq/Duck.
- `GET /api/models/openrouter?task=code` lists current ranked free roster.

## Verified live 2026-12-31 (catalog only, no key)
489 models, 18 zero-price incl. openrouter/free, GLM-5.3:free,
Nemotron-3-Ultra-550B:free, Gemma-4-31B:free, Intellect-4:free.
Live chat with a real user key + device proof pending Fred.

## Holds
No deploy, no APK build, /app-version stays 2.5.5/255, no Treg, no main.
Antigravity: style Paramèt card, build only after Fred approval.
