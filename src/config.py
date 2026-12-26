"""Configuration loader for Kreyòl Ayisyen Hybrid AI.

Loads `config.yaml` and `.env` variables into strongly-typed dataclasses so
every model ID, routing threshold, and runtime flag can be swapped without
modifying source code.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

import yaml
from dotenv import load_dotenv

RoutingMode = Literal["local_only", "local_first", "cloud_first"]
CloudProvider = Literal["gemini", "openai", "groq"]
ASRProvider = Literal["hybrid", "local", "groq"]

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = PROJECT_ROOT / "config.yaml"


@dataclass
class ModelsConfig:
    asr_local: str = "alphaedge-ai/whisper-tiny-hat-16384"
    asr_primary: str = "rish-madan/whisper-large-v3-turbo"
    asr_cloud: str = "whisper-large-v3-turbo"
    asr_provider: ASRProvider = "hybrid"
    llm_local_gguf: str = "Deemug/kakugo-3B-hat-GGUF"
    llm_local_gguf_file: str = "kakugo-3B-hat-Q4_K_M.gguf"
    llm_local_hf: str = "ptrdvn/kakugo-3B-hat"
    llm_cloud: str = "gemini-3.5-flash-lite"
    llm_cloud_provider: CloudProvider = "gemini"
    llm_groq: str = "llama-3.3-70b-versatile"
    mt_orthography_gguf: str = "Atomic-Germ/Hy-MT3-1.8B-i1-GGUF"
    tts_local: str = "facebook/mms-tts-hat"
    tts_primary: str = "multilingual-tts/F5-TTS-OpenBible-Haitian-Creole"


@dataclass
class RoutingConfig:
    max_local_prompt_chars: int = 600
    cloud_escalation_keywords: list[str] = field(
        default_factory=lambda: [
            "chèche sou entènèt",
            "ekri kòd",
            "analize",
            "--cloud",
        ]
    )
    timeout_seconds: float = 15.0
    network_check_host: str = "generativelanguage.googleapis.com"
    network_check_port: int = 443
    network_check_timeout: float = 2.0


@dataclass
class GenerationConfig:
    max_new_tokens: int = 256
    temperature: float = 0.7
    top_p: float = 0.9
    repeat_penalty: float = 1.05
    n_ctx: int = 4096
    n_threads: int = 4
    n_gpu_layers: int = 0
    prefer_gguf: bool = True


@dataclass
class TTSConfig:
    seed: int = 42
    enabled: bool = True


@dataclass
class ServerConfig:
    host: str = "0.0.0.0"
    port: int = 7860


@dataclass
class AppConfig:
    mode: RoutingMode = "local_first"
    models: ModelsConfig = field(default_factory=ModelsConfig)
    routing: RoutingConfig = field(default_factory=RoutingConfig)
    generation: GenerationConfig = field(default_factory=GenerationConfig)
    tts: TTSConfig = field(default_factory=TTSConfig)
    server: ServerConfig = field(default_factory=ServerConfig)

    def validate(self) -> None:
        valid_modes = {"local_only", "local_first", "cloud_first"}
        if self.mode not in valid_modes:
            raise ValueError(
                f"Invalid routing mode '{self.mode}'. Expected one of {sorted(valid_modes)}."
            )
        valid_providers = {"gemini", "openai", "groq"}
        if self.models.llm_cloud_provider not in valid_providers:
            raise ValueError(
                f"Invalid cloud provider '{self.models.llm_cloud_provider}'. "
                f"Expected one of {sorted(valid_providers)}."
            )
        valid_asr_providers = {"hybrid", "local", "groq"}
        if self.models.asr_provider not in valid_asr_providers:
            raise ValueError(
                f"Invalid ASR provider '{self.models.asr_provider}'. "
                f"Expected one of {sorted(valid_asr_providers)}."
            )
        if self.routing.max_local_prompt_chars <= 0:
            raise ValueError("routing.max_local_prompt_chars must be positive.")
        if self.routing.timeout_seconds <= 0:
            raise ValueError("routing.timeout_seconds must be positive.")


def _filter_dataclass_kwargs(cls: type, data: dict[str, Any] | None) -> dict[str, Any]:
    if not data:
        return {}
    allowed = set(cls.__dataclass_fields__.keys())
    return {k: v for k, v in data.items() if k in allowed}


def load_config(config_path: str | Path | None = None) -> AppConfig:
    """Load `.env` and `config.yaml`, applying optional environment overrides."""
    load_dotenv(PROJECT_ROOT / ".env", override=False)

    env_path = os.getenv("KREYOL_AI_CONFIG")
    resolved_path = Path(config_path or env_path or DEFAULT_CONFIG_PATH)
    if not resolved_path.is_absolute():
        resolved_path = PROJECT_ROOT / resolved_path

    raw: dict[str, Any] = {}
    if resolved_path.exists():
        with resolved_path.open("r", encoding="utf-8") as fh:
            loaded = yaml.safe_load(fh)
            if isinstance(loaded, dict):
                raw = loaded

    cfg = AppConfig(
        mode=raw.get("mode", "local_first"),
        models=ModelsConfig(**_filter_dataclass_kwargs(ModelsConfig, raw.get("models"))),
        routing=RoutingConfig(**_filter_dataclass_kwargs(RoutingConfig, raw.get("routing"))),
        generation=GenerationConfig(
            **_filter_dataclass_kwargs(GenerationConfig, raw.get("generation"))
        ),
        tts=TTSConfig(**_filter_dataclass_kwargs(TTSConfig, raw.get("tts"))),
        server=ServerConfig(**_filter_dataclass_kwargs(ServerConfig, raw.get("server"))),
    )

    # Allow lightweight environment overrides for container / CLI deployment
    env_mode = os.getenv("KREYOL_AI_MODE")
    if env_mode:
        cfg.mode = env_mode  # type: ignore[assignment]
    env_host = os.getenv("KREYOL_AI_HOST")
    if env_host:
        cfg.server.host = env_host
    env_port = os.getenv("KREYOL_AI_PORT")
    if env_port:
        cfg.server.port = int(env_port)

    cfg.validate()
    return cfg
