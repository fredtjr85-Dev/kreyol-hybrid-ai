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

## 270 exact-order alignment
- Cron `17 */12 * * *` -> scheduled() -> _orSyncRegistry: GET /models,
  filter prompt="0" AND completion="0" (prefer :free), KV
  `openrouter:registry:v2` TTL 43200s. Schema:
  {version:2, updated_at, source, ttl_seconds:43200,
   pools:{chat_reasoning|vision_multimodal|fast_chat|tool_calling|long_context:
     [{id,name,context,vision,tools,score,pricing:{prompt:"0",completion:"0"}}]},
   counts:{pool:n}}
- Preferred chains (only if live-catalog present + $0; verified live
  2026-12-31, all 7 exist free, catalog 489 models / 18 zero-price):
  vision nemotron-3.5-super-vl:free -> gemma-4-31b-it:free -> openrouter/free;
  reasoning glm-5.3:free -> nemotron-3-ultra-550b-a55b:free -> openrouter/free;
  fast nemotron-3.5-lightning:free -> lfm-3-1.7b:free -> openrouter/free,
  then existing Gemini/Groq/Duck chain.
- Sequential per-model failover on 429/5xx/timeout/empty (attempts diag);
  simulated 429 test: glm-5.3 429 -> nemotron-ultra 200, baz270 9/9.
- Grounded: same buildSystemPrompt (date/location/search context, inline
  [1][2] citation rule, Kreyòl), factual/news temperature 0.15.
- Kreyòl 3-query scoring: tools/openrouter_kreyol_score.mjs (BYOK).
  NO key available in this run -> raw model outputs NOT collected, honest
  no-run; promotion to primary stays on preferred-chain + live-catalog
  evidence until Fred/user-key scoring run.
