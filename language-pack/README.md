# BAZ Haitian Creole (`ht-HT`) Language Pack

Universal system **Text-to-Speech (TTS)**, **Speech-to-Text (STT)**, and **IPN orthography** pack for **BAZ** (`Pale ak Baz ou.`).

## Dual Strategy
| Consumer | Strategy | TTS Order | STT Order |
| :--- | :--- | :--- | :--- |
| **Other System Apps (Language Pack)** | **`local_first_then_cloud`** | Local `facebook/mms-tts-hat` → native OS TTS (`ht-HT`/`fr`) → cloud `/api/tts` | Local Whisper HT → native OS STT → cloud Groq `whisper-large-v3` |
| **BAZ Chatbot** | **`cloud_first_then_local`** | Cloud `/api/tts` → local `facebook/mms-tts-hat` → native OS TTS | Cloud Groq `whisper-large-v3` → local Whisper HT → native OS STT |

- **Live BAZ API:** `https://kreyol-hybrid-ai.fjtrealestate.workers.dev`

## Universal OS Integration

### Linux
```bash
chmod +x language-pack/linux/install_linux.sh language-pack/linux/register_linux_system.sh
./language-pack/linux/install_linux.sh
./language-pack/linux/register_linux_system.sh
```
Installs shared pack data (`~/.local/share/baz-language-pack/ht-HT` or `/usr/local/share/...` as root), CLI commands on `PATH` (`baz-ht-tts`, `baz-ht-stt`), and a **Speech Dispatcher** module (`baz-ht.conf`) so Firefox, Orca, LibreOffice, and `spd-say -o baz-ht` can use Haitian Creole natively.

### Windows 10/11
```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\language-pack\windows\install_windows.ps1
.\language-pack\windows\register_windows_system.ps1
```
Installs shared pack data (`%ProgramData%\BAZ\LanguagePack\ht-HT` or `%LOCALAPPDATA%`), adds `baz-ht-tts.cmd` / `baz-ht-stt.cmd` to `PATH`, and uses `eSpeak-NG` SAPI5 + `System.Speech` for native Windows app discovery.

### Android (API 24+)
Include `language-pack/android/` in your Gradle build:
- Exports **`BazTextToSpeechService`** (`android.intent.action.TTS_SERVICE` + `tts_engine.xml`) so **any Android app** can select **BAZ Kreyòl (`ht-HT`)** under *Settings → Text-to-speech output*.
- Uses local-first (`synthesizeLocalPcm()`) with automatic `/api/tts` cloud fallback.

### iOS 16+ / macOS 13+
Add `language-pack/ios/` as a local Swift package:
- `BazCreoleLanguagePack.swift` exposes `AVSpeechSynthesisProviderVoice` (`ht-HT`) and shared App Group container (`group.com.baz.creole.ht`).
- `Info.plist.snippet` adds `CFBundleLocalizations` (`ht`, `ht-HT`), App Group, and microphone/speech permissions.
- To appear in Apple *Settings → Accessibility → Spoken Content* for all apps, attach the Swift package to a signed `AVSpeechSynthesisProviderAudioUnit` App Extension target.

## Build Bundle
```bash
./scripts/build_language_pack.sh
# Outputs: dist/baz-ht-language-pack-v1.1.0.tar.gz
```
