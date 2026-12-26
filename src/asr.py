"""Local Automatic Speech Recognition (ASR) for Haitian Creole via Whisper."""

from __future__ import annotations

import logging
import math
import threading
from pathlib import Path
from typing import Any

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

from src.config import AppConfig

logger = logging.getLogger(__name__)

TARGET_SAMPLE_RATE = 16000


def _to_mono_float32(audio: np.ndarray) -> np.ndarray:
    """Convert any integer/float PCM waveform into mono float32 in [-1.0, 1.0]."""
    arr = np.asarray(audio)
    if arr.ndim == 2:
        # Handle either (samples, channels) or (channels, samples)
        if arr.shape[1] <= 8:
            arr = arr.mean(axis=1)
        else:
            arr = arr.mean(axis=0)
    if np.issubdtype(arr.dtype, np.integer):
        info = np.iinfo(arr.dtype)
        scale = float(max(abs(info.min), abs(info.max)))
        arr = arr.astype(np.float32) / scale
    else:
        arr = arr.astype(np.float32)
    return np.clip(arr, -1.0, 1.0)


def load_audio_16k(audio_input: str | Path | tuple[int, np.ndarray]) -> np.ndarray:
    """Load audio from a file path or `(sample_rate, ndarray)` tuple at 16 kHz mono float32."""
    if isinstance(audio_input, tuple) and len(audio_input) == 2:
        sr, data = audio_input
        waveform = _to_mono_float32(data)
    else:
        path = Path(audio_input)
        if not path.exists():
            raise FileNotFoundError(f"Audio file not found: {path}")
        try:
            import soundfile as sf  # type: ignore[import-untyped]

            data, sr = sf.read(str(path), always_2d=False)
            waveform = _to_mono_float32(data)
        except Exception:
            sr, data = wavfile.read(str(path))
            waveform = _to_mono_float32(data)

    if waveform.size == 0:
        return np.zeros(0, dtype=np.float32)

    if sr != TARGET_SAMPLE_RATE:
        g = math.gcd(int(sr), TARGET_SAMPLE_RATE)
        up = TARGET_SAMPLE_RATE // g
        down = int(sr) // g
        waveform = resample_poly(waveform, up, down).astype(np.float32)

    return waveform


class LocalWhisperASR:
    """Lazy-loaded local Whisper ASR wrapper tuned for Kreyòl Ayisyen."""

    def __init__(self, config: AppConfig, model_id: str | None = None) -> None:
        self.config = config
        self.model_id = model_id or config.models.asr_local
        self._processor: Any = None
        self._model: Any = None
        self._device: str = "cpu"
        self._lock = threading.Lock()

    @property
    def is_loaded(self) -> bool:
        return self._model is not None and self._processor is not None

    def _load(self) -> None:
        if self.is_loaded:
            return
        with self._lock:
            if self.is_loaded:
                return
            import torch
            from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

            self._device = "cuda" if torch.cuda.is_available() else "cpu"
            dtype = torch.float16 if self._device == "cuda" else torch.float32
            logger.info("Loading local Whisper ASR model '%s' on %s", self.model_id, self._device)
            self._processor = AutoProcessor.from_pretrained(self.model_id)
            self._model = AutoModelForSpeechSeq2Seq.from_pretrained(
                self.model_id,
                dtype=dtype,
            ).to(self._device)
            # Clear legacy forced_decoder_ids so explicit language="ht" / task="transcribe" work cleanly
            if getattr(self._model, "generation_config", None) is not None:
                self._model.generation_config.forced_decoder_ids = None
            self._model.eval()

    def transcribe(self, audio_input: str | Path | tuple[int, np.ndarray]) -> str:
        """Transcribe Haitian Creole audio into text."""
        waveform = load_audio_16k(audio_input)
        if waveform.size == 0:
            return ""

        self._load()
        import torch

        inputs = self._processor(
            waveform,
            sampling_rate=TARGET_SAMPLE_RATE,
            return_tensors="pt",
        )
        input_features = inputs.input_features.to(self._device)
        if self._device == "cuda":
            input_features = input_features.to(torch.float16)

        generate_kwargs: dict[str, Any] = {}
        lang_to_id = getattr(getattr(self._model, "generation_config", None), "lang_to_id", None)
        if isinstance(lang_to_id, dict) and "<|ht|>" in lang_to_id:
            generate_kwargs["language"] = "ht"
            generate_kwargs["task"] = "transcribe"

        with torch.no_grad():
            predicted_ids = self._model.generate(input_features, **generate_kwargs)

        transcript = self._processor.batch_decode(
            predicted_ids,
            skip_special_tokens=True,
            clean_up_tokenization_spaces=False,
        )[0]
        return transcript.strip()
