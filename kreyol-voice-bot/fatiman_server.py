"""Local CPU FastAPI fallback server for jsbeaudry/Fatiman-TTS-v2 (pocket-tts)."""

from __future__ import annotations

import io
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from huggingface_hub import snapshot_download
from pydantic import BaseModel, Field
from scipy.io import wavfile
import torch
import yaml

from pocket_tts import TTSModel

REPO_ID = "jsbeaudry/Fatiman-TTS-v2"
ALLOWED_VOICES = {
    "female1", "female2", "female3", "female4", "female5", "female6",
    "man1", "man2", "man3",
}

model: TTSModel | None = None
model_dir: Path | None = None
voice_states: dict[str, object] = {}


def _resolve_config_path(local_dir: Path) -> Path:
    """Resolve concrete model/tokenizer paths inside config.template.yaml if needed."""
    template_path = local_dir / "config.template.yaml"
    if not template_path.exists():
        # Fall back to any yaml config present in the downloaded repo
        yamls = list(local_dir.glob("*.yaml")) + list(local_dir.glob("*.yml"))
        if not yamls:
            raise FileNotFoundError(f"No YAML config found in {local_dir}")
        return yamls[0]

    text = template_path.read_text(encoding="utf-8")
    if "@MODEL_DIR@" not in text and "{{" not in text and "$MODEL_DIR" not in text:
        return template_path

    # Materialize concrete local paths (Fatiman-TTS-v2 uses @MODEL_DIR@)
    weights = local_dir / "model.safetensors"
    tokenizer = local_dir / "tokenizer.json"
    materialized = text
    for placeholder, target in (
        ("@MODEL_DIR@", str(local_dir)),
        ("{{MODEL_DIR}}", str(local_dir)),
        ("{{WEIGHTS_PATH}}", str(weights)),
        ("{{TOKENIZER_PATH}}", str(tokenizer)),
        ("$MODEL_DIR", str(local_dir)),
    ):
        materialized = materialized.replace(placeholder, target)

    out_path = local_dir / "config.resolved.yaml"
    out_path.write_text(materialized, encoding="utf-8")
    return out_path


def load_voice_state(voice_name: str):
    if voice_name not in voice_states:
        assert model_dir is not None and model is not None
        voice_path = model_dir / "voices" / f"{voice_name}.safetensors"
        if not voice_path.exists():
            raise HTTPException(
                status_code=404,
                detail=f"Voice file not found: {voice_path}",
            )
        voice_states[voice_name] = model.get_state_for_audio_prompt(str(voice_path))
    return voice_states[voice_name]


@asynccontextmanager
async def lifespan(app: FastAPI):
    global model, model_dir
    local_path = snapshot_download(repo_id=REPO_ID)
    model_dir = Path(local_path)

    config_path = _resolve_config_path(model_dir)
    model = TTSModel.load_model(config=str(config_path))
    model.eval()

    for default_voice in ("female1", "man3"):
        try:
            load_voice_state(default_voice)
        except Exception:
            pass

    yield
    voice_states.clear()


app = FastAPI(title="Baz — Fatiman-TTS-v2 CPU Server", lifespan=lifespan)

# Required for mobile APK / WebView / browser requests over LAN or tunnel
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Haitian Creole text (spell out numbers)")
    voice: str = Field("female1", description="female1-female6 or man1-man3")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "assistant": "Baz",
        "model": REPO_ID,
        "cached_voices": list(voice_states.keys()),
        "sample_rate": model.sample_rate if model else None,
    }


@app.post("/tts")
def synthesize(req: TTSRequest):
    if model is None:
        raise HTTPException(status_code=503, detail="Model not loaded yet")

    voice = req.voice.strip().lower()
    if voice not in ALLOWED_VOICES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid voice '{voice}'. Choose one of: {sorted(ALLOWED_VOICES)}",
        )

    try:
        state = load_voice_state(voice)
        with torch.no_grad():
            audio_tensor = model.generate_audio(state, req.text.strip())

        wav_buffer = io.BytesIO()
        wavfile.write(wav_buffer, model.sample_rate, audio_tensor.cpu().numpy())
        return Response(content=wav_buffer.getvalue(), media_type="audio/wav")

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
