# BAZ 2.5.21/271 Hybrid Voice (OpenRouter free + Fatiman fallback)
No deploy/build, /app-version stays 2.5.5/255, no Treg/main, no UI redesign.
## Verified live catalog 2026-12-31 (?output_modalities=speech|transcription)
- Free TTS: fish-audio/s3-pro:free, heygen/heygen-voice-1-turbo:free, fish-audio/s2.1-pro-free:free ($0/$0)
- PAID (excluded): inworld/inworld-tts-2 $0.00002, google/gemini-3.8-flash-lite-tts $0.0000005/$0.000006, fish-audio/s3-pro $0.000015
- Free STT: fish-audio/transcribe-2-pro:free ($0/$0) only. PAID: openai/whisper-large-v3-turbo $0.00000333
- Order names inworld/realtime-tts-2, fish-audio/transcribe-2-pro (no :free) do not exist as free; :free variants used.
## Routing
Worker /api/tts + /api/transcribe, BYOK header x-baz-openrouter-key only (no env/shared key, Fred key never serves others).
TTS chain free pool, 2000ms TTFA cap, 429/5xx/timeout/empty -> fatiman_offline payload, client native Fatiman.
STT free fish -> Groq Whisper fallback. Cron syncs speech registry KV openrouter:speech-registry:v1 12h.
Client: online TTS attempt only with user key+online, else Fatiman; transcribeFast sends key+region.
## Dual formatter + regions
Offline phonetic (youzd ka, pòt sen lisi); online <en>/<fr>/<es>/<pt> spans preserved; numbers/money/dates Kreyòl both.
Region lexicon haiti_west/north/south, us_florida, us_northeast, canada_quebec, latam_caribbean (+aliases) in STT prompt + LLM system prompt.
## Benchmark (tools/voice_benchmark.mjs)
Corpus dual outputs verified in tests. TTFA/CER live NOT measured: no BYOK key in run.
Simulated CER example 0.167 (reference vs normalized). Live: OPENROUTER_API_KEY=<own> node tools/voice_benchmark.mjs
Fatiman TTFA/CER device-pending.
## Fatiman v4
datamiolabs/fatiman-v4-space: public Space, model PRIVATE, siblings only .gitattributes/README/index.html, no downloadable weights.
jsbeaudry/fatiman-v4-space lists model/neutts-backbone-q8_0.gguf, NeuTTS Open License 1.1 (commercial <$1M revenue) - separate decision, not bundled.
## Antigravity
Pull head, Java/aapt2 harness, device test online TTS with Fred BYOK + offline Fatiman fallback, build only after Fred approval.
