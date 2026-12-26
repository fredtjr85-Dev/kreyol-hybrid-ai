"""Dual Interface for Kreyòl Ayisyen Hybrid AI: FastAPI REST API + Gradio Web UI."""

from __future__ import annotations

import base64
import logging
import os
import tempfile
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any, Literal

import gradio as gr
import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from src.config import PROJECT_ROOT, AppConfig, RoutingMode, load_config
from src.pipeline import KreyolHybridPipeline, PipelineResult

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

MAX_CACHED_AUDIO_FILES = 128


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, description="User prompt in Kreyòl Ayisyen or another language.")
    history: list[ChatMessage] = Field(default_factory=list)
    mode: RoutingMode | None = Field(default=None, description="Optional override: local_only, local_first, cloud_first")
    generate_audio: bool = Field(default=True, description="Synthesize deterministic Haitian Creole WAV audio.")
    include_audio_base64: bool = Field(default=False, description="Embed base64 WAV payload directly in JSON.")


class ChatResponse(BaseModel):
    user_text: str
    response: str
    tts_text: str
    backend: Literal["local", "cloud"]
    badge: str
    route_reason: str
    fallback_triggered: bool
    audio_url: str | None = None
    audio_path: str | None = None
    sampling_rate: int | None = None
    audio_base64: str | None = None
    latency_ms: float


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Haitian Creole text to synthesize into speech.")
    include_audio_base64: bool = Field(default=True, description="Include inline base64 WAV payload.")


class TTSResponse(BaseModel):
    tts_text: str
    audio_url: str
    sampling_rate: int
    audio_base64: str | None = None


class AudioRegistry:
    """Bounded registry mapping opaque UUIDs to generated WAV temp files."""

    def __init__(self, max_items: int = MAX_CACHED_AUDIO_FILES) -> None:
        self._items: OrderedDict[str, Path] = OrderedDict()
        self._max_items = max_items

    def register(self, path: str | Path) -> str:
        audio_id = uuid.uuid4().hex
        self._items[audio_id] = Path(path)
        while len(self._items) > self._max_items:
            _, evicted = self._items.popitem(last=False)
            try:
                evicted.unlink(missing_ok=True)
            except OSError:
                pass
        return audio_id

    def get(self, audio_id: str) -> Path | None:
        path = self._items.get(audio_id)
        if path and path.exists():
            return path
        return None


def _build_badge_html(result: PipelineResult) -> str:
    if result.backend == "local":
        bg, fg, border = "#e8f7ee", "#137333", "#a8dab5"
    else:
        bg, fg, border = "#e8f0fe", "#174ea6", "#aecbfa"
    fallback_tag = " · Fallback" if result.fallback_triggered else ""
    return (
        f'<div style="display:inline-flex;align-items:center;gap:8px;padding:6px 12px;'
        f'border-radius:999px;background:{bg};color:{fg};border:1px solid {border};'
        f'font-weight:600;font-size:14px;">'
        f"<span>{result.badge}</span>"
        f'<span style="font-weight:400;opacity:0.85;">({result.route_reason}{fallback_tag} · '
        f"{result.latency_ms:.0f} ms)</span></div>"
    )


def _format_gradio_history(history: list[Any] | None) -> list[dict[str, str]]:
    """Normalize Gradio chat history into `[{'role': ..., 'content': ...}]`."""
    normalized: list[dict[str, str]] = []
    if not history:
        return normalized
    for item in history:
        if isinstance(item, dict) and "role" in item and "content" in item:
            content = item["content"]
            if isinstance(content, list):
                content = " ".join(
                    part.get("text", "") if isinstance(part, dict) else str(part)
                    for part in content
                )
            normalized.append({"role": str(item["role"]), "content": str(content)})
        elif isinstance(item, (list, tuple)) and len(item) == 2:
            u, a = item
            if u:
                normalized.append({"role": "user", "content": str(u)})
            if a:
                normalized.append({"role": "assistant", "content": str(a)})
    return normalized


def build_gradio_interface(pipeline: KreyolHybridPipeline) -> gr.Blocks:
    """Create the interactive Kreyòl Ayisyen Gradio web interface."""
    with gr.Blocks(title="Kreyòl Ayisyen Hybrid AI") as demo:
        gr.Markdown(
            "# 🇭🇹 Kreyòl Ayisyen Hybrid AI\n"
            "**Lokal an premye (Local-First) avèk sipò Cloud otomatik** — "
            "Pale nan mikwo a oubyen ekri an Kreyòl Ayisyen."
        )

        with gr.Row():
            mode_selector = gr.Dropdown(
                choices=["local_first", "local_only", "cloud_first"],
                value=pipeline.config.mode,
                label="Mòd Routaj / Routing Mode",
            )
            tts_toggle = gr.Checkbox(
                value=pipeline.config.tts.enabled,
                label="Jenere Vwa (Local TTS)",
            )
            backend_badge = gr.HTML(
                value=(
                    '<div style="display:inline-flex;padding:6px 12px;border-radius:999px;'
                    'background:#f1f3f4;color:#3c4043;font-size:14px;">'
                    "Prè · Ready (Local-First)</div>"
                ),
                label="Backend",
            )

        chatbot = gr.Chatbot(
            label="Konvèsasyon (Kreyòl Ayisyen)",
            height=420,
        )

        audio_output = gr.Audio(
            label="Repons Vwa (MMS-TTS Kreyòl)",
            type="filepath",
            autoplay=True,
        )

        with gr.Row():
            text_input = gr.Textbox(
                placeholder="Ekri mesaj ou an Kreyòl Ayisyen... (ajoute --cloud oswa 'ekri kòd' pou Cloud)",
                label="Mesaj Tèks",
                scale=4,
            )
            audio_input = gr.Audio(
                sources=["microphone", "upload"],
                type="filepath",
                label="Mikwo / Odyo (Whisper HT)",
                scale=2,
            )

        with gr.Row():
            send_btn = gr.Button("Voye / Send", variant="primary")
            clear_btn = gr.Button("Efase / Clear")

        gr.Examples(
            examples=[
                ["Bonjou! Kijan ou ye jodi a?"],
                ["Eksplike m ki sa entèlijans atifisyèl ye an Kreyòl senp."],
                ["Ekri kòd Python pou kalkile fibonachi --cloud"],
            ],
            inputs=[text_input],
            label="Egzanp Rapid",
        )

        def handle_turn(
            message: str,
            mic_audio: str | None,
            chat_history: list[dict[str, str]] | None,
            selected_mode: RoutingMode,
            enable_tts: bool,
        ) -> tuple[list[dict[str, str]], str, str | None, str, None]:
            normalized_history = _format_gradio_history(chat_history)
            result = pipeline.process_turn(
                text=message,
                audio_input=mic_audio,
                history=normalized_history,
                mode_override=selected_mode,
                generate_audio=enable_tts,
            )
            updated_history = list(normalized_history)
            if result.user_text:
                updated_history.append({"role": "user", "content": result.user_text})
            updated_history.append(
                {
                    "role": "assistant",
                    "content": f"{result.badge}\n\n{result.response_text}",
                }
            )
            return (
                updated_history,
                _build_badge_html(result),
                result.audio_path,
                "",
                None,
            )

        def clear_conversation() -> tuple[list[Any], str, None, str, None]:
            return (
                [],
                '<div style="display:inline-flex;padding:6px 12px;border-radius:999px;'
                'background:#f1f3f4;color:#3c4043;font-size:14px;">Prè · Ready</div>',
                None,
                "",
                None,
            )

        send_btn.click(
            fn=handle_turn,
            inputs=[text_input, audio_input, chatbot, mode_selector, tts_toggle],
            outputs=[chatbot, backend_badge, audio_output, text_input, audio_input],
        )
        text_input.submit(
            fn=handle_turn,
            inputs=[text_input, audio_input, chatbot, mode_selector, tts_toggle],
            outputs=[chatbot, backend_badge, audio_output, text_input, audio_input],
        )
        clear_btn.click(
            fn=clear_conversation,
            outputs=[chatbot, backend_badge, audio_output, text_input, audio_input],
        )

    return demo


def create_app(
    config: AppConfig | None = None,
    pipeline: KreyolHybridPipeline | None = None,
    *,
    mount_gradio: bool = True,
) -> FastAPI:
    """Create the FastAPI application and optionally mount the Gradio UI at `/`."""
    cfg = config or (pipeline.config if pipeline is not None else load_config())
    pipe = pipeline or KreyolHybridPipeline(cfg)
    audio_registry = AudioRegistry()

    app = FastAPI(
        title="Kreyòl Ayisyen Hybrid AI API",
        version="0.1.0",
        description="Local-first Haitian Creole voice & text AI with seamless cloud escalation.",
    )
    cors_origins_env = os.getenv("KREYOL_CORS_ORIGINS", "*").strip()
    cors_origins = (
        ["*"]
        if cors_origins_env == "*"
        else [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.state.pipeline = pipe
    app.state.audio_registry = audio_registry
    web_dir = PROJECT_ROOT / "web"

    def _serialize_result(result: PipelineResult, include_b64: bool) -> ChatResponse:
        audio_url: str | None = None
        audio_b64: str | None = None
        if result.audio_path:
            audio_id = audio_registry.register(result.audio_path)
            audio_url = f"/api/audio/{audio_id}"
            if include_b64:
                wav_bytes = Path(result.audio_path).read_bytes()
                audio_b64 = base64.b64encode(wav_bytes).decode("ascii")

        return ChatResponse(
            user_text=result.user_text,
            response=result.response_text,
            tts_text=result.tts_text,
            backend=result.backend,
            badge=result.badge,
            route_reason=result.route_reason,
            fallback_triggered=result.fallback_triggered,
            audio_url=audio_url,
            audio_path=result.audio_path,
            sampling_rate=result.sampling_rate,
            audio_base64=audio_b64,
            latency_ms=round(result.latency_ms, 2),
        )

    @app.get("/health")
    def health() -> dict[str, Any]:
        from src.router import has_groq_api_key

        cloud_ok, cloud_reason = pipe.router.can_use_cloud()
        groq_ok = has_groq_api_key()
        return {
            "status": "ok",
            "mode": cfg.mode,
            "cloud_available": cloud_ok,
            "cloud_status": cloud_reason,
            "groq_configured": groq_ok,
            "asr_provider": cfg.models.asr_provider,
            "asr_active": "groq" if (groq_ok and cfg.models.asr_provider in ("hybrid", "groq")) else "local",
            "models": {
                "asr_local": cfg.models.asr_local,
                "asr_cloud": cfg.models.asr_cloud,
                "llm_local_gguf": cfg.models.llm_local_gguf,
                "llm_local_hf": cfg.models.llm_local_hf,
                "llm_cloud": cfg.models.llm_cloud,
                "llm_groq": cfg.models.llm_groq,
                "tts_local": cfg.models.tts_local,
            },
        }

    @app.post("/api/chat", response_model=ChatResponse)
    def api_chat(req: ChatRequest) -> ChatResponse:
        history = [{"role": m.role, "content": m.content} for m in req.history]
        result = pipe.process_turn(
            text=req.message,
            history=history,
            mode_override=req.mode,
            generate_audio=req.generate_audio,
        )
        return _serialize_result(result, include_b64=req.include_audio_base64)

    @app.post("/api/chat/audio", response_model=ChatResponse)
    async def api_chat_audio(
        file: UploadFile = File(...),
        mode: RoutingMode | None = Form(default=None),
        generate_audio: bool = Form(default=True),
        include_audio_base64: bool = Form(default=False),
    ) -> ChatResponse:
        suffix = Path(file.filename or "input.wav").suffix or ".wav"
        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")

        with tempfile.NamedTemporaryFile(prefix="kreyol_in_", suffix=suffix, delete=False) as tmp:
            tmp.write(data)
            tmp_path = Path(tmp.name)

        try:
            result = pipe.process_turn(
                audio_input=tmp_path,
                mode_override=mode,
                generate_audio=generate_audio,
            )
        finally:
            tmp_path.unlink(missing_ok=True)

        return _serialize_result(result, include_b64=include_audio_base64)

    @app.get("/api/audio/{audio_id}")
    def get_audio(audio_id: str) -> FileResponse:
        path = audio_registry.get(audio_id)
        if path is None:
            raise HTTPException(status_code=404, detail="Audio clip not found or expired.")
        return FileResponse(path=str(path), media_type="audio/wav", filename=f"{audio_id}.wav")

    @app.post("/api/tts", response_model=TTSResponse)
    def api_tts(req: TTSRequest) -> TTSResponse:
        from src.normalizer import normalize_for_tts

        tts_text = normalize_for_tts(req.text, for_mms_vocab=False) or req.text.strip()
        wav_path, sr = pipe.tts.synthesize(tts_text)
        audio_id = audio_registry.register(wav_path)
        audio_b64 = (
            base64.b64encode(Path(wav_path).read_bytes()).decode("ascii")
            if req.include_audio_base64
            else None
        )
        return TTSResponse(
            tts_text=tts_text,
            audio_url=f"/api/audio/{audio_id}",
            sampling_rate=sr,
            audio_base64=audio_b64,
        )

    @app.get("/studio")
    @app.get("/studio/")
    def studio_app() -> FileResponse:
        index_path = web_dir / "index.html"
        if not index_path.exists():
            raise HTTPException(status_code=404, detail="Studio UI not found.")
        return FileResponse(path=str(index_path), media_type="text/html")

    @app.get("/studio/assets/{asset_name}")
    def studio_assets(asset_name: str) -> FileResponse:
        allowed_assets = {
            "styles.css": "text/css",
            "app.js": "application/javascript",
        }
        media_type = allowed_assets.get(asset_name)
        if media_type is None:
            raise HTTPException(status_code=404, detail="Asset not found.")
        asset_path = web_dir / asset_name
        if not asset_path.exists():
            raise HTTPException(status_code=404, detail="Asset not found.")
        return FileResponse(path=str(asset_path), media_type=media_type)

    @app.get("/embed")
    @app.get("/embed/")
    def embed_app() -> FileResponse:
        embed_path = web_dir / "embed.html"
        if not embed_path.exists():
            raise HTTPException(status_code=404, detail="Embed UI not found.")
        return FileResponse(path=str(embed_path), media_type="text/html")

    @app.get("/sdk/kreyol-widget.js")
    def widget_sdk() -> FileResponse:
        sdk_path = web_dir / "sdk" / "kreyol-widget.js"
        if not sdk_path.exists():
            raise HTTPException(status_code=404, detail="Widget SDK not found.")
        return FileResponse(path=str(sdk_path), media_type="application/javascript")

    if mount_gradio:
        demo = build_gradio_interface(pipe)
        app = gr.mount_gradio_app(
            app,
            demo,
            path="/",
            allowed_paths=[tempfile.gettempdir()],
        )

    return app


app = create_app()


def main() -> None:
    cfg = load_config()
    logger.info("Starting Kreyòl Ayisyen Hybrid AI on %s:%d", cfg.server.host, cfg.server.port)
    uvicorn.run(
        "src.main:app",
        host=cfg.server.host,
        port=cfg.server.port,
        reload=False,
    )


if __name__ == "__main__":
    main()
