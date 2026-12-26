# 🇭🇹 Kreyòl Ayisyen Hybrid AI

A production-ready, **local-first** Haitian Creole (`ht` / `Kreyòl Ayisyen`, standard IPN orthography) voice and text conversational AI system with **seamless cloud fallback**.

## Architecture

```text
[User Input: Mic Audio or Text]
       │
       ▼
[Stage 1: Local ASR (Whisper HT)] ──(if audio)──► Raw Creole Transcript
       │
       ▼
[Stage 2: Hybrid Router]
   ├─► Checks mode, complexity keywords, prompt length, network, & API key
   │
   ├──(Simple / Offline / Private)──► [Stage 3A: Local LLM (kakugo-3B-hat)]
   │                                          │
   └──(Complex / Web / Flagged)─────► [Stage 3B: Cloud LLM (Gemini 3.5 Flash Lite)]
                                              │
                                              ▼
                                 [Stage 4: Creole Text Normalizer]
                                              │
                                              ▼
                                 [Stage 5: Deterministic Local TTS (MMS-TTS)]
                                              │
                                              ▼
                                  [Output: Text + WAV Stream]
```

## Model Stack

| Stage | Primary Local Model | Lightweight / CPU Fallback | Cloud Fallback |
| :--- | :--- | :--- | :--- |
| **ASR** | `rish-madan/whisper-large-v3-turbo` | `alphaedge-ai/whisper-tiny-hat-16384` | Gemini Audio API |
| **LLM** | `Deemug/kakugo-3B-hat-GGUF` (`llama.cpp`) | `ptrdvn/kakugo-3B-hat` (`transformers`) | `gemini-3.5-flash-lite` / `gpt-4o-mini` |
| **Normalizer / MT** | `Atomic-Germ/Hy-MT3-1.8B-i1-GGUF` | `src/normalizer.py` (IPN + TTS prep) | Canonical System Prompt |
| **TTS** | `multilingual-tts/F5-TTS-OpenBible-Haitian-Creole` | `facebook/mms-tts-hat` | Optional Cloud TTS |

All model IDs, routing thresholds, and escalation keywords are configurable in `config.yaml` without touching source code.

## Quick Start

### 1. Create Virtual Environment & Install Dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2. Configure Environment (Optional for Cloud Escalation)

```bash
cp .env.example .env
# Add GEMINI_API_KEY=... (or OPENAI_API_KEY=...) to .env
# Leave blank to run 100% offline in local-only mode!
```

### 3. Launch the Server (Gradio UI + FastAPI REST API)

```bash
python -m src.main
```

- **Standalone Testing & Integration Studio:** `http://localhost:7860/studio`
- **Iframe Embed Widget:** `http://localhost:7860/embed`
- **Web Component SDK:** `http://localhost:7860/sdk/kreyol-widget.js`
- **Gradio Web UI:** `http://localhost:7860/`
- **Health Check:** `GET http://localhost:7860/health`
- **Text Chat API:** `POST http://localhost:7860/api/chat`
- **Audio Chat API:** `POST http://localhost:7860/api/chat/audio`

### Embedding into Any App (Web Component)

```html
<script src="http://localhost:7860/sdk/kreyol-widget.js"></script>
<kreyol-ai-widget
  api-url="http://localhost:7860"
  mode="local_first"
  theme="light"
  position="bottom-right"
  title="Asistan Kreyòl"
  voice="true">
</kreyol-ai-widget>
```

### Example API Request

```bash
curl -X POST http://localhost:7860/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Bonjou! Kijan ou ye?", "generate_audio": true}'
```

Force cloud escalation via keyword or flag:

```bash
curl -X POST http://localhost:7860/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Ekri kòd Python pou triye yon lis", "generate_audio": false}'
```

## Running Verification Tests

```bash
pytest -v
```
