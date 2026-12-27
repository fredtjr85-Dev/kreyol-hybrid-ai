"""Zero-cost Haitian Creole TTS API (`jsbeaudry/Fatiman-TTS-v2`) for Hugging Face Spaces.

Exposes:
  - GET  /health       -> service status, loaded model, cached voices, sample rate
  - GET  /test-audio   -> quick PCM16 WAV sample in Haitian Creole
  - POST /tts          -> raw audio/wav (pcm_s16le mono) for direct mobile/web playback
  - POST /api/tts      -> JSON {tts_text, audio_base64, sampling_rate, provider, voice} for Cloudflare Worker proxy
"""

from __future__ import annotations

import base64
import io
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from huggingface_hub import snapshot_download
from pydantic import BaseModel, Field
from scipy.io import wavfile

from pocket_tts import TTSModel

REPO_ID = "jsbeaudry/Fatiman-TTS-v2"
DEFAULT_VOICE_PROMPT = "hf://kyutai/tts-voices/alba-mackenna/casual.wav"
ALLOWED_VOICES = {
    "female1", "female2", "female3", "female4", "female5", "female6",
    "man1", "man2", "man3", "alba",
}
VOICE_PROMPT_ALIASES = {
    "alba": DEFAULT_VOICE_PROMPT,
    "casual": DEFAULT_VOICE_PROMPT,
}

_model: TTSModel | None = None
_model_dir: Path | None = None
_voice_states: dict[str, object] = {}


def _resolve_config_path(local_dir: Path) -> Path:
    template_path = local_dir / "config.template.yaml"
    if not template_path.exists():
        yamls = list(local_dir.glob("*.yaml")) + list(local_dir.glob("*.yml"))
        if not yamls:
            raise FileNotFoundError(f"No YAML config found in {local_dir}")
        return yamls[0]

    text = template_path.read_text(encoding="utf-8")
    if "@MODEL_DIR@" not in text and "{{" not in text and "$MODEL_DIR" not in text:
        return template_path

    materialized = (
        text.replace("@MODEL_DIR@", str(local_dir))
        .replace("{{MODEL_DIR}}", str(local_dir))
        .replace("{{WEIGHTS_PATH}}", str(local_dir / "model.safetensors"))
        .replace("{{TOKENIZER_PATH}}", str(local_dir / "tokenizer.json"))
        .replace("$MODEL_DIR", str(local_dir))
    )
    out_path = local_dir / "config.resolved.yaml"
    out_path.write_text(materialized, encoding="utf-8")
    return out_path


def _clean_text(text: str) -> str:
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", text or "", flags=re.IGNORECASE)
    cleaned = re.sub(r"```[\s\S]*?```", " Men kòd la anba a. ", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)/?", r"\1", cleaned)
    cleaned = re.sub(r"[`*_#>~]", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _tensor_to_pcm16_wav(audio_tensor: torch.Tensor, sample_rate: int) -> bytes:
    audio = audio_tensor.detach().cpu().numpy().astype(np.float32)
    audio = np.squeeze(audio)
    if audio.ndim > 1:
        audio = audio.mean(axis=0)
    audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)
    if audio.size > 0:
        audio = audio - float(np.mean(audio))
    peak = float(np.max(np.abs(audio))) if audio.size > 0 else 0.0
    if peak > 1e-5:
        audio = (audio / peak) * 0.95
    pcm16 = np.clip(audio * 32767.0, -32768, 32767).astype(np.int16)
    buf = io.BytesIO()
    wavfile.write(buf, int(sample_rate), pcm16)
    return buf.getvalue()


def _load_voice_state(voice_name: str):
    key = voice_name.strip()
    if key.lower() in VOICE_PROMPT_ALIASES:
        prompt_ref = VOICE_PROMPT_ALIASES[key.lower()]
    elif key.startswith("hf://"):
        prompt_ref = key
    else:
        prompt_ref = None

    if key not in _voice_states:
        if _model is None:
            raise HTTPException(status_code=503, detail="Model not loaded yet")
        if prompt_ref is not None:
            _voice_states[key] = _model.get_state_for_audio_prompt(prompt_ref)
        else:
            if _model_dir is None:
                raise HTTPException(status_code=503, detail="Model not loaded yet")
            voice_path = _model_dir / "voices" / f"{key.lower()}.safetensors"
            if not voice_path.exists():
                raise HTTPException(status_code=404, detail=f"Voice not found: {key}")
            _voice_states[key] = _model.get_state_for_audio_prompt(str(voice_path))
    return _voice_states[key]


def _synthesize(text: str, voice: str) -> tuple[bytes, int, str]:
    if _model is None:
        raise HTTPException(status_code=503, detail="Model not loaded yet")
    raw = voice.strip()
    if raw.startswith("hf://") or raw.lower() in ALLOWED_VOICES or raw.lower() in VOICE_PROMPT_ALIASES:
        chosen = raw
    else:
        chosen = "female1"
    state = _load_voice_state(chosen)
    with torch.no_grad():
        audio_tensor = _model.generate_audio(state, text)
    sr = int(_model.sample_rate)
    return _tensor_to_pcm16_wav(audio_tensor, sr), sr, chosen


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _model, _model_dir
    local_path = snapshot_download(repo_id=REPO_ID)
    _model_dir = Path(local_path)
    config_path = _resolve_config_path(_model_dir)
    _model = TTSModel.load_model(config=str(config_path))
    _model.eval()
    for v in ("female1", "man3"):
        try:
            _load_voice_state(v)
        except Exception:
            pass
    yield
    _voice_states.clear()


app = FastAPI(title="BAZ Haitian Creole TTS (Fatiman-TTS-v2)", version="1.3.1", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    voice: str = Field("female1")
    include_audio_base64: bool = True


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "service": "BAZ Haitian Creole TTS",
        "model": REPO_ID,
        "status": "ok",
        "voices": sorted(ALLOWED_VOICES),
        "endpoints": {
            "health": "/health",
            "test_audio": "/test-audio",
            "tts_wav": "POST /tts",
            "tts_json": "POST /api/tts",
        },
    }


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "assistant": "Baz",
        "model": REPO_ID,
        "format": "pcm_s16le_mono_wav",
        "loaded": _model is not None,
        "sample_rate": int(_model.sample_rate) if _model else None,
        "cached_voices": sorted(_voice_states.keys()),
        "voices": sorted(ALLOWED_VOICES),
    }


@app.get("/test-audio")
def test_audio(voice: str = "female1") -> Response:
    wav_bytes, _, _ = _synthesize("Bonjou! Mwen se Baz, e vwa Kreyòl Ayisyen an ap mache byen!", voice)
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={
            "Content-Length": str(len(wav_bytes)),
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store",
        },
    )


@app.post("/tts")
def tts_wav(req: TTSRequest) -> Response:
    tts_text = _clean_text(req.text)
    if not tts_text:
        raise HTTPException(status_code=400, detail="No speakable text after cleanup.")
    wav_bytes, _, _ = _synthesize(tts_text, req.voice)
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={
            "Content-Length": str(len(wav_bytes)),
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store",
        },
    )


@app.post("/api/tts")
def api_tts(req: TTSRequest) -> dict[str, Any]:
    tts_text = _clean_text(req.text)
    if not tts_text:
        raise HTTPException(status_code=400, detail="No speakable text after cleanup.")
    wav_bytes, sr, chosen = _synthesize(tts_text, req.voice)
    return {
        "tts_text": tts_text,
        "audio_base64": base64.b64encode(wav_bytes).decode("ascii") if req.include_audio_base64 else None,
        "audio_url": None,
        "sampling_rate": sr,
        "voice": chosen,
        "provider": "fatiman-tts-v2",
    }
