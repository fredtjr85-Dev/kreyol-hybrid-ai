"""Lightweight Haitian Creole TTS API (`facebook/mms-tts-hat`) for Hugging Face Spaces."""

from __future__ import annotations

import base64
import io
import re
import threading
from typing import Any

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from scipy.io import wavfile
from transformers import AutoTokenizer, VitsModel

MODEL_ID = "facebook/mms-tts-hat"
SEED = 42
PAUSE_SECONDS = 0.22

app = FastAPI(title="BAZ Haitian Creole TTS", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

_lock = threading.Lock()
_tokenizer: Any = None
_model: Any = None


def _ensure_model() -> tuple[Any, Any]:
    global _tokenizer, _model
    if _model is not None and _tokenizer is not None:
        return _tokenizer, _model
    with _lock:
        if _model is None or _tokenizer is None:
            _tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
            _model = VitsModel.from_pretrained(MODEL_ID)
            _model.eval()
    return _tokenizer, _model


def clean_for_tts(text: str) -> str:
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", text or "", flags=re.IGNORECASE)
    cleaned = re.sub(r"```[\s\S]*?```", " Men kòd la anba a. ", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"[`*_#>~]", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def split_sentences(text: str, max_chars: int = 180) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+", text) if p.strip()]
    chunks: list[str] = []
    current = ""
    for part in parts:
        if len(f"{current} {part}".strip()) <= max_chars:
            current = f"{current} {part}".strip()
        else:
            if current:
                chunks.append(current)
            current = part[:max_chars] if len(part) > max_chars else part
    if current:
        chunks.append(current)
    return chunks or ([text[:max_chars]] if text else [])


def synthesize_wav_bytes(text: str) -> tuple[bytes, int]:
    tokenizer, model = _ensure_model()
    sr = int(getattr(model.config, "sampling_rate", 16000))
    chunks = split_sentences(text)
    if not chunks:
        return b"", sr

    segments: list[np.ndarray] = []
    pause = np.zeros(int(sr * PAUSE_SECONDS), dtype=np.float32)

    with _lock, torch.no_grad():
        for i, chunk in enumerate(chunks):
            torch.manual_seed(SEED)
            inputs = tokenizer(chunk, return_tensors="pt")
            if inputs["input_ids"].shape[-1] == 0:
                continue
            wav = model(**inputs).waveform.squeeze().cpu().numpy().astype(np.float32)
            if wav.size == 0:
                continue
            if i > 0 and segments:
                segments.append(pause)
            segments.append(wav)

    if not segments:
        return b"", sr

    merged = np.concatenate(segments)
    merged = np.nan_to_num(merged, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(merged)))
    if peak > 0.0:
        merged = (merged / peak) * 0.95
    pcm = np.clip(merged * 32767.0, -32768.0, 32767.0).astype(np.int16)

    buf = io.BytesIO()
    wavfile.write(buf, sr, pcm)
    return buf.getvalue(), sr


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    include_audio_base64: bool = True


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "service": "BAZ Haitian Creole TTS",
        "model": MODEL_ID,
        "status": "ok",
        "endpoints": {"health": "/health", "tts": "POST /api/tts"},
    }


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "model": MODEL_ID,
        "loaded": _model is not None,
    }


@app.post("/api/tts")
def api_tts(req: TTSRequest) -> dict[str, Any]:
    tts_text = clean_for_tts(req.text)
    if not tts_text:
        raise HTTPException(status_code=400, detail="No speakable text after cleanup.")
    wav_bytes, sr = synthesize_wav_bytes(tts_text)
    if not wav_bytes:
        raise HTTPException(status_code=500, detail="TTS synthesis returned empty audio.")
    return {
        "tts_text": tts_text,
        "audio_base64": base64.b64encode(wav_bytes).decode("ascii") if req.include_audio_base64 else None,
        "audio_url": None,
        "sampling_rate": sr,
        "provider": "mms-tts-hat",
    }
