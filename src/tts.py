"""Deterministic Local Text-to-Speech (TTS) for Haitian Creole (`facebook/mms-tts-hat`)."""

from __future__ import annotations

import logging
import tempfile
import threading
from pathlib import Path
from typing import Any

import numpy as np
from scipy.io import wavfile

from src.config import AppConfig
from src.normalizer import normalize_for_tts, split_tts_sentences

logger = logging.getLogger(__name__)


def waveform_to_int16(waveform: np.ndarray) -> np.ndarray:
    """Normalize a floating-point audio waveform safely to `int16` PCM."""
    arr = np.asarray(waveform, dtype=np.float32).squeeze()
    if arr.ndim > 1:
        arr = arr.reshape(-1)
    if arr.size == 0:
        return np.zeros(0, dtype=np.int16)

    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(arr)))
    if peak > 0.0:
        # Leave small headroom (0.95) to avoid digital clipping in browser audio players
        arr = (arr / peak) * 0.95
    return np.clip(arr * 32767.0, -32768.0, 32767.0).astype(np.int16)


def save_wav_tempfile(waveform_int16: np.ndarray, sampling_rate: int) -> Path:
    """Write normalized `int16` audio safely to a temporary WAV file."""
    with tempfile.NamedTemporaryFile(
        prefix="kreyol_tts_",
        suffix=".wav",
        delete=False,
    ) as tmp:
        wav_path = Path(tmp.name)
    wavfile.write(str(wav_path), int(sampling_rate), waveform_int16)
    return wav_path


class LocalCreoleTTS:
    """Deterministic local Haitian Creole TTS using `facebook/mms-tts-hat`."""

    def __init__(self, config: AppConfig, model_id: str | None = None) -> None:
        self.config = config
        self.model_id = model_id or config.models.tts_local
        self.seed = config.tts.seed
        self._tokenizer: Any = None
        self._model: Any = None
        self._device: str = "cpu"
        self._lock = threading.Lock()

    @property
    def is_loaded(self) -> bool:
        return self._model is not None and self._tokenizer is not None

    @property
    def sampling_rate(self) -> int:
        if self._model is not None:
            return int(getattr(self._model.config, "sampling_rate", 16000))
        return 16000

    def _load(self) -> None:
        if self.is_loaded:
            return
        with self._lock:
            if self.is_loaded:
                return
            import torch
            from transformers import AutoTokenizer, VitsModel

            self._device = "cuda" if torch.cuda.is_available() else "cpu"
            logger.info("Loading local TTS model '%s' on %s", self.model_id, self._device)
            self._tokenizer = AutoTokenizer.from_pretrained(self.model_id)
            self._model = VitsModel.from_pretrained(self.model_id).to(self._device)
            self._model.eval()

    def _synthesize_chunk(self, mms_text: str) -> np.ndarray:
        import torch

        torch.manual_seed(self.seed)
        if self._device == "cuda":
            torch.cuda.manual_seed_all(self.seed)

        inputs = self._tokenizer(mms_text, return_tensors="pt")
        inputs = {k: v.to(self._device) for k, v in inputs.items()}
        with torch.no_grad():
            output = self._model(**inputs).waveform
        return output.detach().cpu().float().numpy().squeeze()

    def synthesize(self, text: str) -> tuple[Path, int]:
        """Synthesize Haitian Creole text into a normalized int16 WAV temp file.

        Splits multi-sentence responses into clean sentence chunks with natural
        220 ms pauses so VITS alignment and prosody remain crisp.

        Returns:
            A tuple `(wav_path, sampling_rate)`.
        """
        sentences = split_tts_sentences(text, max_chars=180)
        mms_chunks = [normalize_for_tts(s, for_mms_vocab=True) for s in sentences]
        mms_chunks = [c for c in mms_chunks if c]
        if not mms_chunks:
            mms_chunks = ["bonjou"]

        self._load()
        sr = self.sampling_rate
        pause = np.zeros(int(sr * 0.22), dtype=np.float32)

        segments: list[np.ndarray] = []
        with self._lock:
            for idx, chunk in enumerate(mms_chunks):
                wave = self._synthesize_chunk(chunk)
                if wave.ndim > 1:
                    wave = wave.reshape(-1)
                if wave.size > 0:
                    segments.append(wave.astype(np.float32))
                    if idx < len(mms_chunks) - 1:
                        segments.append(pause)

        combined = np.concatenate(segments) if segments else np.zeros(int(sr * 0.2), dtype=np.float32)
        pcm16 = waveform_to_int16(combined)
        wav_path = save_wav_tempfile(pcm16, sr)
        logger.info(
            "Synthesized %d chunks / %d samples (%d Hz) -> %s",
            len(mms_chunks),
            pcm16.size,
            sr,
            wav_path,
        )
        return wav_path, sr
