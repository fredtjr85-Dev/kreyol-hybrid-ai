"""Tests for the Groq + Whisper hybrid bridge and SDK regression guards."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

import numpy as np

from src.asr import HybridWhisperASR
from src.config import AppConfig, PROJECT_ROOT
from src.router import has_cloud_api_key, has_groq_api_key


def _dummy_audio() -> tuple[int, np.ndarray]:
    return (16000, np.zeros(1600, dtype=np.float32))


def test_groq_key_helpers(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert has_groq_api_key() is False
    assert has_cloud_api_key("groq") is False

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_123")
    assert has_groq_api_key() is True
    assert has_cloud_api_key("groq") is True


def test_hybrid_asr_uses_groq_when_configured():
    cfg = AppConfig()
    cfg.models.asr_provider = "hybrid"

    local = MagicMock()
    local.transcribe.return_value = "lokal"

    groq = MagicMock()
    groq.is_configured = True
    groq.model_id = "whisper-large-v3-turbo"
    groq.transcribe.return_value = "Bonjou zanmi!"

    asr = HybridWhisperASR(cfg, local_asr=local, groq_asr=groq)
    text, backend = asr.transcribe_with_meta(_dummy_audio())

    assert text == "Bonjou zanmi!"
    assert backend == "groq"
    assert asr.last_backend == "groq"
    local.transcribe.assert_not_called()


def test_hybrid_asr_falls_back_to_local_on_groq_error():
    cfg = AppConfig()
    cfg.models.asr_provider = "hybrid"

    local = MagicMock()
    local.transcribe.return_value = "repons lokal"

    groq = MagicMock()
    groq.is_configured = True
    groq.model_id = "whisper-large-v3-turbo"
    groq.transcribe.side_effect = RuntimeError("network down")

    asr = HybridWhisperASR(cfg, local_asr=local, groq_asr=groq)
    text, backend = asr.transcribe_with_meta(_dummy_audio())

    assert text == "repons lokal"
    assert backend == "local"
    assert asr.last_backend == "local"
    local.transcribe.assert_called_once()


def test_hybrid_asr_respects_local_mode():
    cfg = AppConfig()
    cfg.models.asr_provider = "local"

    local = MagicMock()
    local.transcribe.return_value = "sèlman lokal"

    groq = MagicMock()
    groq.is_configured = True

    asr = HybridWhisperASR(cfg, local_asr=local, groq_asr=groq)
    assert asr.should_try_groq() is False
    assert asr.transcribe(_dummy_audio()) == "sèlman lokal"
    groq.transcribe.assert_not_called()


def test_config_validates_groq_and_asr_provider():
    cfg = AppConfig()
    cfg.models.llm_cloud_provider = "groq"
    cfg.models.asr_provider = "groq"
    cfg.validate()


def test_frontend_has_no_canned_filler():
    sdk_text = Path(PROJECT_ROOT / "web/sdk/kreyol-widget.js").read_text(encoding="utf-8")
    app_text = Path(PROJECT_ROOT / "web/app.js").read_text(encoding="utf-8")
    assert "Mwen tande w byen!" not in sdk_text
    assert "Mwen tande w byen!" not in app_text
