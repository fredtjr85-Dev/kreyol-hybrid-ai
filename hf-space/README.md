---
title: BAZ Haitian Creole TTS
emoji: 🎙️
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
short_description: Zero-cost Fatiman-TTS-v2 Haitian Creole voice API for BAZ
---

# BAZ — Haitian Creole TTS (`jsbeaudry/Fatiman-TTS-v2`)

Zero-cost Haitian Creole Text-to-Speech microservice designed for **Hugging Face Spaces (Free CPU Basic)**.
Serves 9 authentic Haitian Creole voices (`female1`–`female6`, `man1`–`man3`) as clean 24 kHz 16-bit mono PCM WAV.

## Endpoints
- `GET /health` — Health, model, sample rate, and available voices
- `GET /test-audio?voice=female1` — Sample Haitian Creole WAV
- `POST /tts` — Raw `audio/wav` (`{"text": "Bonjou!", "voice": "female1"}`)
- `POST /api/tts` — JSON base64 WAV for Cloudflare Worker `TTS_SPACE_URL`
