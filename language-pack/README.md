# BAZ Haitian Creole (`ht-HT`) Language Pack

Cross-platform **Text-to-Speech (TTS)**, **Speech-to-Text (STT)**, and **IPN orthography** pack for **BAZ** (`Pale ak Baz ou.`).

- **Strategy:** `cloud_first_then_local`
  - **STT:** Groq `whisper-large-v3` (cloud, `language="ht"`) → local `alphaedge-ai/whisper-tiny-hat-16384` (~46 MB) or `rish-madan/whisper-large-v3-turbo` (~1.5 GB)
  - **TTS:** Server `facebook/mms-tts-hat` (~139 MB, 16 kHz mono WAV) → native device TTS fallback (`ht-HT` → `fr-HT` → `fr-CA` → `fr-FR`)
  - **LLM:** Groq `openai/gpt-oss-120b` → Gemini `gemini-3.5-flash-lite` → local `Deemug/kakugo-3B-hat-GGUF` (~2.0 GB)
- **Live Cloud-First API:** `https://kreyol-hybrid-ai.fjtrealestate.workers.dev`

## Contents

| Path | Platform | Included |
| :--- | :--- | :--- |
| `core/` | All | `manifest.json`, `creole_lexicon.json` (IPN rules, 21 TTS abbreviations, 11 idiom fixes, BAZ phrases) |
| `linux/` | Linux | `requirements-linux.txt`, `install_linux.sh` (`ffmpeg`, `libsndfile1`, `portaudio19-dev`, `espeak-ng`, Python deps) |
| `windows/` | Windows 10/11 | `requirements-windows.txt`, `install_windows.ps1` (`winget` FFmpeg & eSpeak-NG, `pywin32`, `sounddevice`, `pyttsx3`) |
| `android/` | Android (API 24+) | `build.gradle.kts`, `AndroidManifest.xml`, `BazCreoleVoiceClient.kt` (OkHttp + Coroutines + `TextToSpeech`) |
| `ios/` | iOS 16+ / macOS 13+ | `Package.swift`, `Info.plist.snippet`, `BazCreoleVoiceClient.swift` (native `URLSession` + `AVFoundation`) |

## Quick Start

### Linux
```bash
chmod +x language-pack/linux/install_linux.sh
./language-pack/linux/install_linux.sh
```

### Windows (PowerShell)
```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\language-pack\windows\install_windows.ps1
```

### Android (Kotlin / Gradle)
Include `language-pack/android` as a Gradle module, request `RECORD_AUDIO` at runtime, then call `BazCreoleVoiceClient(context)`.

### iOS (Swift Package Manager)
Add `language-pack/ios` as a local Swift package, copy the keys from `Info.plist.snippet` into your app's `Info.plist`, then call `BazCreoleVoiceClient()`.

### Build Distributable Bundle
```bash
./scripts/build_language_pack.sh
# Outputs: dist/baz-ht-language-pack-v1.0.0.tar.gz
```
