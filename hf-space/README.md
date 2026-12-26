---
title: BAZ Haitian Creole TTS
emoji: 🎙️
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
short_description: Free facebook/mms-tts-hat Haitian Creole voice API for BAZ
---

# BAZ — Haitian Creole TTS (`facebook/mms-tts-hat`)

Lightweight, deterministic Haitian Creole Text-to-Speech microservice designed for **Hugging Face Spaces (Free CPU Basic)**.

## Endpoints
- `GET /health` — Health & model status
- `POST /api/tts` — Body: `{"text": "Wi, m la. Kisa w bezwen?", "include_audio_base64": true}`
  - Returns: `{"tts_text", "audio_base64", "sampling_rate": 16000, "provider": "mms-tts-hat"}`
