# Register BAZ Haitian Creole (ht-HT) Language Pack for all Windows apps.
# Strategy for system apps: local_first_then_cloud (BAZ chatbot itself remains cloud_first).
$ErrorActionPreference = "Stop"

$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PackRoot = Resolve-Path (Join-Path $Dir "..")
$RepoRoot = Resolve-Path (Join-Path $PackRoot "..")

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($IsAdmin) {
    $BaseDir = Join-Path $env:ProgramData "BAZ\LanguagePack\ht-HT"
    $Scope = "Machine"
} else {
    $BaseDir = Join-Path $env:LOCALAPPDATA "BAZ\LanguagePack\ht-HT"
    $Scope = "User"
}
$BinDir = Join-Path $BaseDir "bin"
New-Item -ItemType Directory -Force -Path $BaseDir, $BinDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $PackRoot "core") $BaseDir

$Py = Join-Path $RepoRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $Py)) { $Py = "python" }

# Universal CLI shim: baz-ht-tts.cmd (local-first MMS-TTS / eSpeak-NG / SAPI5 -> cloud fallback)
@"
@echo off
setlocal
set TEXT=%*
if exist "$Py" (
  "$Py" -c "import os,sys; sys.path.insert(0,r'$RepoRoot'); from src.config import load_config; from src.tts import LocalCreoleTTS; p,_=LocalCreoleTTS(load_config()).synthesize(os.environ['TEXT']); import winsound; winsound.PlaySound(str(p), winsound.SND_FILENAME)" 2>nul && exit /b 0
)
where espeak-ng >nul 2>nul && (espeak-ng -v ht "%TEXT%" 2>nul || espeak-ng -v fr "%TEXT%") && exit /b 0
powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak($env:TEXT)"
"@ | Set-Content -Encoding ASCII (Join-Path $BinDir "baz-ht-tts.cmd")

# Universal CLI shim: baz-ht-stt.cmd (local-first Whisper HT -> cloud Groq Whisper fallback)
@"
@echo off
setlocal
set AUDIO=%~1
if "%AUDIO%"=="" (echo Usage: baz-ht-stt ^<audio.wav^> & exit /b 2)
"$Py" -c "import os,sys; sys.path.insert(0,r'$RepoRoot'); from src.config import load_config; from src.asr import LocalWhisperASR; print(LocalWhisperASR(load_config()).transcribe(os.environ['AUDIO']))" 2>nul && exit /b 0
curl.exe -sf -X POST "https://kreyol-hybrid-ai.fjtrealestate.workers.dev/api/chat/audio" -F "file=@%AUDIO%" -F "mode=cloud_first"
"@ | Set-Content -Encoding ASCII (Join-Path $BinDir "baz-ht-stt.cmd")

# Add BinDir to PATH (User or Machine scope)
$CurPath = [Environment]::GetEnvironmentVariable("Path", $Scope)
if ($CurPath -notlike "*$BinDir*") {
    [Environment]::SetEnvironmentVariable("Path", "$CurPath;$BinDir", $Scope)
}

Write-Host "==> BAZ Haitian Creole Language Pack registered ($Scope scope)" -ForegroundColor Green
Write-Host "    Shared data:  $BaseDir"
Write-Host "    CLI commands: $BinDir\baz-ht-tts.cmd, $BinDir\baz-ht-stt.cmd"
Write-Host "    Note: SAPI5 apps automatically discover eSpeak-NG ht voice when installed via install_windows.ps1."
