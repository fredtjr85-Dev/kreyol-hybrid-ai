"""End-to-end Kreyòl Ayisyen Hybrid AI pipeline orchestrator.

Coordinates:
  Stage 1: Local ASR (Whisper HT)
  Stage 2: Hybrid Router (Local-First vs. Cloud Escalation)
  Stage 3: Local LLM (kakugo-3B-hat) or Cloud LLM (Gemini / OpenAI) with fallback safety
  Stage 4: Creole Text Normalizer (display + TTS preparation)
  Stage 5: Deterministic Local TTS (facebook/mms-tts-hat)
"""

from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from src.asr import HybridWhisperASR
from src.config import AppConfig, RoutingMode, load_config
from src.llm_cloud import CloudCreoleLLM
from src.llm_local import LocalCreoleLLM
from src.normalizer import CREOLE_SYSTEM_PROMPT, normalize_for_display, normalize_for_tts
from src.router import BackendTarget, HybridRouter
from src.tts import LocalCreoleTTS

logger = logging.getLogger(__name__)

OFFLINE_ERROR_MESSAGE_HT = (
    "Eskize m, sistèm lokal la rankontre yon pwoblèm teknik pou reponn kounye a. "
    "Tanpri eseye ankò oubyen verifye si modèl lokal yo byen enstale."
)


@dataclass
class PipelineResult:
    """Structured output of a single text or voice conversational turn."""

    user_text: str
    response_text: str
    tts_text: str
    backend: BackendTarget
    route_reason: str
    fallback_triggered: bool = False
    audio_path: str | None = None
    sampling_rate: int | None = None
    latency_ms: float = 0.0

    @property
    def badge(self) -> str:
        return "🟢 Local" if self.backend == "local" else "☁️ Cloud"


class KreyolHybridPipeline:
    """End-to-end orchestrator implementing local-first execution with seamless fallback."""

    def __init__(
        self,
        config: AppConfig | None = None,
        *,
        asr: Any | None = None,
        llm_local: Any | None = None,
        llm_cloud: Any | None = None,
        tts: Any | None = None,
        router: HybridRouter | None = None,
    ) -> None:
        self.config = config or load_config()
        self.asr = asr if asr is not None else HybridWhisperASR(self.config)
        self.llm_local = llm_local if llm_local is not None else LocalCreoleLLM(self.config)
        self.llm_cloud = llm_cloud if llm_cloud is not None else CloudCreoleLLM(self.config)
        self.tts = tts if tts is not None else LocalCreoleTTS(self.config)
        self.router = router if router is not None else HybridRouter(self.config)

    def _call_local_with_timeout(
        self,
        prompt: str,
        history: list[dict[str, str]] | None,
    ) -> str:
        # Avoid tripping per-turn inference timeout during one-time model load from disk
        ensure_loaded = getattr(self.llm_local, "ensure_loaded", None)
        if callable(ensure_loaded):
            ensure_loaded()

        timeout = float(self.config.routing.timeout_seconds)
        executor = ThreadPoolExecutor(max_workers=1)
        future = executor.submit(
            self.llm_local.generate,
            prompt,
            history=history,
            system_prompt=CREOLE_SYSTEM_PROMPT,
        )
        try:
            return future.result(timeout=timeout)
        except FutureTimeoutError as exc:
            future.cancel()
            raise TimeoutError(
                f"Local LLM inference exceeded timeout of {timeout:.1f}s"
            ) from exc
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    def transcribe(self, audio_input: str | Path | tuple[int, Any]) -> str:
        """Stage 1: Transcribe Haitian Creole audio locally using Whisper."""
        return self.asr.transcribe(audio_input)

    def process_turn(
        self,
        *,
        text: str | None = None,
        audio_input: str | Path | tuple[int, Any] | None = None,
        history: list[dict[str, str]] | None = None,
        mode_override: RoutingMode | None = None,
        generate_audio: bool | None = None,
    ) -> PipelineResult:
        """Run the full 5-stage hybrid pipeline for a text or voice turn."""
        start = time.perf_counter()

        # Stage 1: Optional Local ASR
        user_text = (text or "").strip()
        if audio_input is not None:
            transcript = self.transcribe(audio_input).strip()
            if transcript:
                user_text = f"{user_text} {transcript}".strip() if user_text else transcript

        if not user_text:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            return PipelineResult(
                user_text="",
                response_text="Tanpri ekri yon mesaj oubyen pale nan mikwo a.",
                tts_text="Tanpri ekri yon mesaj oubyen pale nan mikwo a.",
                backend="local",
                route_reason="empty_input",
                latency_ms=elapsed_ms,
            )

        # Stage 2: Hybrid Router
        decision = self.router.route(user_text, mode_override=mode_override)
        actual_backend: BackendTarget = decision.backend
        route_reason = decision.reason
        fallback_triggered = False
        prompt_for_llm = decision.cleaned_prompt

        # Stage 3: Execute LLM with bidirectional fallback safety
        raw_response = ""
        if decision.backend == "local":
            try:
                raw_response = self._call_local_with_timeout(prompt_for_llm, history)
            except Exception as local_exc:
                logger.warning("Local LLM failed (%s); evaluating cloud fallback.", local_exc)
                if decision.cloud_available:
                    try:
                        raw_response = self.llm_cloud.generate(
                            prompt_for_llm,
                            history=history,
                            system_prompt=CREOLE_SYSTEM_PROMPT,
                        )
                        actual_backend = "cloud"
                        fallback_triggered = True
                        route_reason = f"fallback_from_local:{type(local_exc).__name__}"
                    except Exception as cloud_exc:
                        logger.error("Cloud fallback after local failure also failed: %s", cloud_exc)
                        raw_response = OFFLINE_ERROR_MESSAGE_HT
                        actual_backend = "local"
                        fallback_triggered = True
                        route_reason = f"degraded_error:{type(local_exc).__name__}"
                else:
                    raw_response = OFFLINE_ERROR_MESSAGE_HT
                    actual_backend = "local"
                    fallback_triggered = True
                    route_reason = f"offline_local_error:{type(local_exc).__name__}"
        else:
            try:
                raw_response = self.llm_cloud.generate(
                    prompt_for_llm,
                    history=history,
                    system_prompt=CREOLE_SYSTEM_PROMPT,
                )
            except Exception as cloud_exc:
                logger.warning(
                    "Cloud LLM failed (%s); gracefully falling back to local LLM.",
                    cloud_exc,
                )
                fallback_triggered = True
                actual_backend = "local"
                route_reason = f"fallback_from_cloud:{type(cloud_exc).__name__}"
                try:
                    raw_response = self._call_local_with_timeout(prompt_for_llm, history)
                except Exception as local_exc:
                    logger.error("Local fallback after cloud failure also failed: %s", local_exc)
                    raw_response = OFFLINE_ERROR_MESSAGE_HT
                    route_reason = f"degraded_error:{type(cloud_exc).__name__}"

        # Stage 4: Haitian Creole Normalization
        display_text = normalize_for_display(raw_response) or OFFLINE_ERROR_MESSAGE_HT
        tts_text = normalize_for_tts(display_text, for_mms_vocab=False)

        # Stage 5: Deterministic Local TTS
        audio_path: str | None = None
        sampling_rate: int | None = None
        should_tts = self.config.tts.enabled if generate_audio is None else generate_audio
        if should_tts and tts_text:
            try:
                wav_path, sr = self.tts.synthesize(tts_text)
                audio_path = str(wav_path)
                sampling_rate = sr
            except Exception as tts_exc:
                logger.warning("Local TTS failed (%s); returning text response without audio.", tts_exc)

        elapsed_ms = (time.perf_counter() - start) * 1000.0
        logger.info(
            'Completed turn backend="%s" reason="%s" fallback=%s latency_ms=%.1f',
            actual_backend,
            route_reason,
            fallback_triggered,
            elapsed_ms,
        )

        return PipelineResult(
            user_text=user_text,
            response_text=display_text,
            tts_text=tts_text,
            backend=actual_backend,
            route_reason=route_reason,
            fallback_triggered=fallback_triggered,
            audio_path=audio_path,
            sampling_rate=sampling_rate,
            latency_ms=elapsed_ms,
        )
