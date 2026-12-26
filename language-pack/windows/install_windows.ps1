# BAZ Haitian Creole (ht-HT) Language Pack Installer — Windows 10/11 (PowerShell)
$ErrorActionPreference = "Stop"

$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Resolve-Path (Join-Path $Dir "..\..")

Write-Host "==> BAZ Haitian Creole Language Pack (Windows)" -ForegroundColor Cyan
$MemGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
Write-Host "    RAM: ${MemGB} GB | CPUs: $env:NUMBER_OF_PROCESSORS"

if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "==> Installing FFmpeg & eSpeak-NG via winget..."
    winget install --id Gyan.FFmpeg --accept-package-agreements --accept-source-agreements --silent
    winget install --id eSpeak-NG.eSpeak-NG --accept-package-agreements --accept-source-agreements --silent
} else {
    Write-Warning "winget not found. Install FFmpeg and eSpeak-NG manually if you need offline audio tools."
}

$Venv = Join-Path $Root ".venv"
if (-not (Test-Path $Venv)) {
    python -m venv $Venv
}

$Pip = Join-Path $Venv "Scripts\pip.exe"
$Py = Join-Path $Venv "Scripts\python.exe"

Write-Host "==> Installing Python packages..."
& $Pip install --upgrade pip
& $Pip install -r (Join-Path $Dir "requirements-windows.txt")

Write-Host ""
Write-Host "Done! Strategy: cloud_first (Groq whisper-large-v3 + Gemini fallback)." -ForegroundColor Green
Write-Host "To pre-cache offline models (TTS + fast ASR + LLM), run:"
Write-Host "  $Py $Root\scripts\download_models.py"
