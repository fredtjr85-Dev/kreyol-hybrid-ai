"""Acceptance tests for end-to-end KreyolHybridPipeline (Section 6 criteria 1-4)."""

from __future__ import annotations

import logging
import time
from pathlib import Path

import numpy as np
from scipy.io import wavfile

from src.config import AppConfig
from src.pipeline import KreyolHybridPipeline
from src.router import HybridRouter
from src.tts import save_wav_tempfile, waveform_to_int16


class StubASR:
    def transcribe(self, audio_input) -> str:
        return "Bonjou, kijan tan an ye jodi a?"


class StubLocalLLM:
    def __init__(self, reply: str = "Bonjou! Mwen byen, mèsi anpil.", delay: float = 0.0, fail: bool = False) -> None:
        self.reply = reply
        self.delay = delay
        self.fail = fail
        self.calls = 0

    def generate(self, prompt: str, *, history=None, system_prompt: str = "") -> str:
        self.calls += 1
        if self.delay > 0:
            time.sleep(self.delay)
        if self.fail:
            raise RuntimeError("Simulated OOM in local LLM")
        return self.reply


class StubCloudLLM:
    def __init__(self, reply: str = "Men repons **Cloud** la an Kreyòl.", fail: bool = False) -> None:
        self.reply = reply
        self.fail = fail
        self.calls = 0

    def generate(self, prompt: str, *, history=None, system_prompt: str = "") -> str:
        self.calls += 1
        if self.fail:
            raise RuntimeError("Simulated Cloud API failure")
        return self.reply


class StubTTS:
    def synthesize(self, text: str) -> tuple[Path, int]:
        sr = 16000
        t = np.linspace(0, 0.25, int(sr * 0.25), endpoint=False, dtype=np.float32)
        wave = 0.5 * np.sin(2.0 * np.pi * 440.0 * t)
        pcm16 = waveform_to_int16(wave)
        return save_wav_tempfile(pcm16, sr), sr


def test_acceptance_1_offline_text_and_voice_roundtrip(tmp_path: Path) -> None:
    """Criterion 1: local_only + disconnected network completes text and voice round-trip."""
    cfg = AppConfig(mode="local_only")
    router = HybridRouter(cfg, network_checker=lambda: False, api_key_checker=lambda: False)
    local_llm = StubLocalLLM()
    cloud_llm = StubCloudLLM()
    pipe = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=local_llm,
        llm_cloud=cloud_llm,
        tts=StubTTS(),
        router=router,
    )

    # Create dummy input wav for voice round-trip
    in_wav = tmp_path / "mic.wav"
    wavfile.write(str(in_wav), 16000, np.zeros(1600, dtype=np.int16))

    res = pipe.process_turn(audio_input=in_wav)
    assert res.backend == "local"
    assert res.badge == "🟢 Local"
    assert res.user_text == "Bonjou, kijan tan an ye jodi a?"
    assert local_llm.calls == 1
    assert cloud_llm.calls == 0
    assert res.audio_path is not None

    # Criterion 4: WAV quality verification
    out_path = Path(res.audio_path)
    assert out_path.exists() and out_path.stat().st_size > 44
    sr, samples = wavfile.read(str(out_path))
    assert sr == 16000
    assert samples.dtype == np.int16
    assert samples.size > 0
    assert int(np.max(np.abs(samples))) > 1000
    out_path.unlink(missing_ok=True)


def test_acceptance_2_escalation_dispatches_to_cloud_and_logs(caplog) -> None:
    """Criterion 2: 'ekri kòd' or >600 chars with key dispatches to Cloud and logs backend=\"cloud\"."""
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)
    local_llm = StubLocalLLM()
    cloud_llm = StubCloudLLM()
    pipe = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=local_llm,
        llm_cloud=cloud_llm,
        tts=StubTTS(),
        router=router,
    )

    with caplog.at_level(logging.INFO):
        res_kw = pipe.process_turn(text="Tanpri ekri kòd Python pou yon kalkilatris", generate_audio=False)
        res_len = pipe.process_turn(text="Kreyòl Ayisyen " * 50, generate_audio=False)

    assert res_kw.backend == "cloud"
    assert res_kw.badge == "☁️ Cloud"
    assert res_len.backend == "cloud"
    assert cloud_llm.calls == 2
    assert local_llm.calls == 0
    assert 'backend="cloud"' in caplog.text
    # Ensure markdown stripped from TTS text
    assert "**" not in res_kw.tts_text


def test_acceptance_3_graceful_degradation_without_api_key(monkeypatch) -> None:
    """Criterion 3: Unset GEMINI_API_KEY on complex prompt cleanly falls back to Local."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True)  # uses real env check
    local_llm = StubLocalLLM(reply="Mwen kapab ede w lokalman san kle API.")
    cloud_llm = StubCloudLLM()
    pipe = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=local_llm,
        llm_cloud=cloud_llm,
        tts=StubTTS(),
        router=router,
    )

    res = pipe.process_turn(text="Ekri kòd konplèks --cloud " + ("z" * 650), generate_audio=False)
    assert res.backend == "local"
    assert res.route_reason == "missing_cloud_api_key"
    assert local_llm.calls == 1
    assert cloud_llm.calls == 0


def test_local_failure_and_timeout_auto_fallback_to_cloud() -> None:
    """Step 3.5: Local runtime error or timeout automatically retries via Cloud when online."""
    cfg = AppConfig(mode="local_first")
    cfg.routing.timeout_seconds = 0.1
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)

    # Case A: local raises OOM/RuntimeError
    pipe_err = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=StubLocalLLM(fail=True),
        llm_cloud=StubCloudLLM(reply="Cloud reponn apre erè lokal."),
        tts=StubTTS(),
        router=router,
    )
    res_err = pipe_err.process_turn(text="Bonjou!", generate_audio=False)
    assert res_err.backend == "cloud"
    assert res_err.fallback_triggered is True
    assert "fallback_from_local:RuntimeError" in res_err.route_reason

    # Case B: local exceeds timeout_seconds
    pipe_to = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=StubLocalLLM(delay=0.5),
        llm_cloud=StubCloudLLM(reply="Cloud reponn apre delè lokal ekspire."),
        tts=StubTTS(),
        router=router,
    )
    res_to = pipe_to.process_turn(text="Bonjou!", generate_audio=False)
    assert res_to.backend == "cloud"
    assert res_to.fallback_triggered is True
    assert "fallback_from_local:TimeoutError" in res_to.route_reason


def test_cloud_failure_gracefully_falls_back_to_local() -> None:
    """If Cloud raises at runtime, cleanly degrade to Local without crashing."""
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)
    pipe = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=StubLocalLLM(reply="Repons sekou lokal."),
        llm_cloud=StubCloudLLM(fail=True),
        tts=StubTTS(),
        router=router,
    )
    res = pipe.process_turn(text="Ekri kòd Python", generate_audio=False)
    assert res.backend == "local"
    assert res.fallback_triggered is True
    assert res.response_text == "Repons sekou lokal."
