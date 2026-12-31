# BAZ 2.5.22/272 — Locked OpenRouter pools (live 2026-12-31 harness)
Base ba7c0892. No deploy/build, /app-version stays 2.5.5/255, no Treg/main, UI untouched.
- chat_reasoning/default: z-ai/glm-5.3:free -> nvidia/nemotron-3-ultra-550b-a55b:free (backup) -> openrouter/free -> Gemini/Groq/DuckDuckGo.
- fast_chat: z-ai/glm-5.3:free -> Gemini/Groq. Lightning + Liquid removed (Kreyòl repetition loops), excluded from fast ranking/registry.
- vision: nemotron-3.5-super-vl:free -> google/gemma-4-31b-it:free (429 live, vision-only) -> openrouter/free.
- Locked pools never add ranked extras (_orChain).
- TTS: fish-audio/s3-pro:free (322-675ms TTFA) -> fish-audio/s2.1-pro-free:free (799ms) -> Fatiman offline. HeyGen removed/excluded until mp3+voice format bug fixed.
- STT: Groq Whisper primary; fish-audio/transcribe-2-pro:free demoted behind Groq (402 without $0.50 balance), skipped on failure; local Whisper offline fallback.
Gates: baz270 9/9, baz271 6/6 (see commit report for full suite).
Antigravity: pull head, Java/aapt2 harness, build only after Fred approval.
