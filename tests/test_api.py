"""FastAPI REST endpoint and Gradio integration tests."""

from __future__ import annotations

import io
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from scipy.io import wavfile

from src.config import AppConfig
from src.main import create_app
from src.pipeline import KreyolHybridPipeline
from src.router import HybridRouter
from tests.test_pipeline import StubASR, StubCloudLLM, StubLocalLLM, StubTTS


def _make_test_client(*, cloud_ready: bool = True) -> TestClient:
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(
        cfg,
        network_checker=lambda: cloud_ready,
        api_key_checker=lambda: cloud_ready,
    )
    pipe = KreyolHybridPipeline(
        cfg,
        asr=StubASR(),
        llm_local=StubLocalLLM(),
        llm_cloud=StubCloudLLM(),
        tts=StubTTS(),
        router=router,
    )
    app = create_app(config=cfg, pipeline=pipe, mount_gradio=True)
    return TestClient(app)


def test_health_endpoint() -> None:
    client = _make_test_client(cloud_ready=False)
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["mode"] == "local_first"
    assert body["cloud_available"] is False


def test_api_chat_local_and_audio_download() -> None:
    client = _make_test_client(cloud_ready=True)
    resp = client.post(
        "/api/chat",
        json={"message": "Bonjou!", "generate_audio": True, "include_audio_base64": True},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["backend"] == "local"
    assert data["badge"] == "🟢 Local"
    assert data["audio_url"].startswith("/api/audio/")
    assert data["audio_base64"]

    audio_resp = client.get(data["audio_url"])
    assert audio_resp.status_code == 200
    assert audio_resp.headers["content-type"] == "audio/wav"
    assert audio_resp.content[:4] == b"RIFF"

    # Clean up generated temp file
    if data.get("audio_path"):
        Path(data["audio_path"]).unlink(missing_ok=True)


def test_api_chat_cloud_escalation() -> None:
    client = _make_test_client(cloud_ready=True)
    resp = client.post(
        "/api/chat",
        json={"message": "Ekri kòd Python pou yon lis", "generate_audio": False},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["backend"] == "cloud"
    assert data["badge"] == "☁️ Cloud"


def test_api_chat_audio_endpoint() -> None:
    client = _make_test_client(cloud_ready=False)
    buf = io.BytesIO()
    wavfile.write(buf, 16000, np.zeros(1600, dtype=np.int16))
    buf.seek(0)

    resp = client.post(
        "/api/chat/audio",
        files={"file": ("voice.wav", buf.getvalue(), "audio/wav")},
        data={"generate_audio": "true"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["backend"] == "local"
    assert data["user_text"] == "Bonjou, kijan tan an ye jodi a?"
    assert data["audio_url"]
    if data.get("audio_path"):
        Path(data["audio_path"]).unlink(missing_ok=True)


def test_studio_embed_sdk_and_cors_routes() -> None:
    client = _make_test_client(cloud_ready=True)

    studio_resp = client.get("/studio")
    assert studio_resp.status_code == 200
    assert "BAZ" in studio_resp.text
    assert "Pale ak Baz ou." in studio_resp.text
    assert "MWEN" not in studio_resp.text
    assert "settings-drawer" in studio_resp.text
    assert studio_resp.text.count("baz-bar ") == 8

    css_resp = client.get("/studio/assets/styles.css")
    assert css_resp.status_code == 200
    assert "text/css" in css_resp.headers["content-type"]

    js_resp = client.get("/studio/assets/app.js")
    assert js_resp.status_code == 200
    assert "KreyolHybridSDK" in js_resp.text

    embed_resp = client.get("/embed")
    assert embed_resp.status_code == 200
    assert "kreyol-widget.js" in embed_resp.text

    sdk_resp = client.get("/sdk/kreyol-widget.js")
    assert sdk_resp.status_code == 200
    assert "kreyol-ai-widget" in sdk_resp.text

    # Verify cross-origin CORS header so external apps can embed and call /api/chat
    cors_resp = client.get("/health", headers={"Origin": "https://partner-app.example"})
    assert cors_resp.status_code == 200
    assert cors_resp.headers.get("access-control-allow-origin") == "*"


def test_api_tts_endpoint() -> None:
    client = _make_test_client(cloud_ready=False)
    resp = client.post(
        "/api/tts",
        json={"text": "Bonjou! Mwen anfòm wi, mèsi anpil.", "include_audio_base64": True},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["sampling_rate"] == 16000
    assert data["audio_url"].startswith("/api/audio/")
    assert data["audio_base64"]
    wav_resp = client.get(data["audio_url"])
    assert wav_resp.status_code == 200
    assert wav_resp.content[:4] == b"RIFF"


