"""Local CPU FastAPI server for Baz (jsbeaudry/Fatiman-TTS-v2 + Feedback + App Version)."""

from __future__ import annotations

import io
import json
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from huggingface_hub import snapshot_download
from pydantic import BaseModel, Field
from scipy.io import wavfile
import torch

from pocket_tts import TTSModel
from creole_tts_norm import normalize_for_creole_tts

REPO_ID = "jsbeaudry/Fatiman-TTS-v2"
LOCAL_MODEL_DIR = Path(os.getenv("FATIMAN_LOCAL_DIR", "./models/fatiman-tts-v2"))
DEFAULT_VOICE_PROMPT = "hf://kyutai/tts-voices/alba-mackenna/casual.wav"
ALLOWED_VOICES = {
    "female1", "female2", "female3", "female4", "female5", "female6",
    "man1", "man2", "man3", "alba",
}
VOICE_PROMPT_ALIASES = {
    "alba": DEFAULT_VOICE_PROMPT,
    "casual": DEFAULT_VOICE_PROMPT,
}
FEEDBACK_LOG = Path("feedback_log.jsonl")
CURRENT_APP_VERSION = "1.4.1"

model: TTSModel | None = None
model_dir: Path | None = None
voice_states: dict[str, object] = {}


def tensor_to_pcm16_wav(audio_tensor: torch.Tensor, sample_rate: int) -> bytes:
    """Convert raw float32 model output into clean 16-bit mono PCM WAV for mobile/APK."""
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
    wav_buffer = io.BytesIO()
    wavfile.write(wav_buffer, int(sample_rate), pcm16)
    return wav_buffer.getvalue()


def _resolve_config_path(local_dir: Path) -> Path:
    """Materialize concrete local paths inside config.template.yaml (@MODEL_DIR@)."""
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


def _load_fatiman_model() -> tuple[TTSModel, Path]:
    """Load Fatiman-TTS-v2 cleanly on both pocket-tts==4.0.1 and newer versions."""
    if (LOCAL_MODEL_DIR / "config.template.yaml").exists():
        local_path = LOCAL_MODEL_DIR
    else:
        local_path = Path(snapshot_download(repo_id=REPO_ID))
    config_path = _resolve_config_path(local_path)
    tts_model = TTSModel.load_model(config=str(config_path))
    tts_model.eval()
    return tts_model, local_path


def load_voice_state(voice_name: str):
    key = voice_name.strip()
    if key.lower() in VOICE_PROMPT_ALIASES:
        prompt_ref = VOICE_PROMPT_ALIASES[key.lower()]
    elif key.startswith("hf://"):
        prompt_ref = key
    else:
        prompt_ref = None

    if key not in voice_states:
        assert model is not None
        if prompt_ref is not None:
            voice_states[key] = model.get_state_for_audio_prompt(prompt_ref)
        else:
            assert model_dir is not None
            voice_path = model_dir / "voices" / f"{key.lower()}.safetensors"
            if not voice_path.exists():
                raise HTTPException(status_code=404, detail=f"Voice not found: {voice_path}")
            voice_states[key] = model.get_state_for_audio_prompt(str(voice_path))
    return voice_states[key]


@asynccontextmanager
async def lifespan(app: FastAPI):
    global model, model_dir
    model, model_dir = _load_fatiman_model()

    for default_voice in ("female1", "man3"):
        try:
            load_voice_state(default_voice)
        except Exception:
            pass
    yield
    voice_states.clear()


app = FastAPI(title="Baz — Fatiman-TTS-v2 + Feedback + Update Server", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1)
    voice: str = Field("female1")


class FeedbackItem(BaseModel):
    category: str = Field(..., description="stt_error | tts_error | creole_quality | wrong_fact | bug | feature")
    user_transcript: str | None = None
    bot_reply: str | None = None
    correction: str | None = None
    device_info: str | None = None
    app_version: str | None = None
    timestamp: str | None = None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "assistant": "Baz",
        "model": REPO_ID,
        "format": "pcm_s16le_mono_wav",
        "cached_voices": list(voice_states.keys()),
        "sample_rate": int(model.sample_rate) if model else None,
        "app_version": CURRENT_APP_VERSION,
    }


@app.get("/app-version")
def app_version():
    return {
        "latest_version": CURRENT_APP_VERSION,
        "notes_ht": "Vwa natif Android, mo kle Baz amelyore, ak sistèm kòmantè pou amelyore Kreyòl la.",
        "download_url": "https://github.com/fredtjr85-Dev/kreyol-hybrid-ai/releases/latest",
    }


@app.post("/feedback")
def collect_feedback(item: FeedbackItem):
    record = item.model_dump()
    record["received_at"] = datetime.now(timezone.utc).isoformat()
    with FEEDBACK_LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")
    return {"status": "saved", "received_at": record["received_at"]}


@app.get("/test-audio")
def test_audio(voice: str = "female1"):
    """Open http://<YOUR_PC_LAN_IP>:8000/test-audio on your phone to verify voice works."""
    return synthesize(
        TTSRequest(
            text="Bonjou! Mwen rele Baz. Vwa mwen ap mache byen kounye a, ki sa m ka fè pou ou?",
            voice=voice,
        )
    )


@app.post("/tts")
def synthesize(req: TTSRequest):
    if model is None:
        raise HTTPException(status_code=503, detail="Model not loaded yet")

    raw_voice = req.voice.strip()
    if raw_voice.startswith("hf://"):
        voice = raw_voice
    else:
        voice = raw_voice.lower()
        if voice not in ALLOWED_VOICES and voice not in VOICE_PROMPT_ALIASES:
            raise HTTPException(status_code=400, detail=f"Invalid voice '{voice}'.")

    try:
        state = load_voice_state(voice)
        clean_text = normalize_for_creole_tts(req.text)
        if not clean_text:
            raise HTTPException(status_code=400, detail="No speakable text after normalization.")
        with torch.no_grad():
            audio_tensor = model.generate_audio(state, clean_text)

        wav_bytes = tensor_to_pcm16_wav(audio_tensor, model.sample_rate)
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={
                "Content-Length": str(len(wav_bytes)),
                "Accept-Ranges": "bytes",
                "Cache-Control": "no-store",
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
