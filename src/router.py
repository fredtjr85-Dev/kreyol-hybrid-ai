"""Hybrid Router (Escalation Gate) for Kreyòl Ayisyen Hybrid AI.

Deterministically decides whether a user prompt should run on the local model
(`"local"`) or escalate to a cloud frontier model (`"cloud"`), with strict
offline and missing-credential safety.
"""

from __future__ import annotations

import logging
import os
import re
import socket
from dataclasses import dataclass
from typing import Callable, Literal

from src.config import AppConfig, RoutingMode

logger = logging.getLogger(__name__)

BackendTarget = Literal["local", "cloud"]


@dataclass(frozen=True)
class RouteDecision:
    """Result of the hybrid routing evaluation."""

    backend: BackendTarget
    reason: str
    cleaned_prompt: str
    cloud_available: bool


def has_groq_api_key() -> bool:
    """Return True if `GROQ_API_KEY` is configured for Groq Whisper/LLM."""
    return bool((os.getenv("GROQ_API_KEY") or "").strip())


def has_cloud_api_key(provider: str = "gemini") -> bool:
    """Return True if the required API key for the configured cloud provider is set."""
    if provider == "openai":
        return bool((os.getenv("OPENAI_API_KEY") or "").strip())
    if provider == "groq":
        return has_groq_api_key()
    return bool((os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip())


def is_network_available(
    host: str = "generativelanguage.googleapis.com",
    port: int = 443,
    timeout: float = 2.0,
) -> bool:
    """Fast TCP reachability probe to verify cloud connectivity without throwing."""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def strip_control_flags(prompt: str) -> str:
    """Remove explicit routing flags like `--cloud` or `--local` from user text."""
    cleaned = re.sub(r"(?i)(?:^|\s)--(cloud|local)(?=\s|$)", " ", prompt)
    return re.sub(r"\s+", " ", cleaned).strip()


class HybridRouter:
    """Deterministic, testable escalation router with dependency injection for probes."""

    def __init__(
        self,
        config: AppConfig,
        *,
        network_checker: Callable[[], bool] | None = None,
        api_key_checker: Callable[[], bool] | None = None,
    ) -> None:
        self.config = config
        self._network_checker = network_checker or (
            lambda: is_network_available(
                host=self.config.routing.network_check_host,
                port=self.config.routing.network_check_port,
                timeout=self.config.routing.network_check_timeout,
            )
        )
        self._api_key_checker = api_key_checker or (
            lambda: has_cloud_api_key(self.config.models.llm_cloud_provider)
        )

    def can_use_cloud(self, mode_override: RoutingMode | None = None) -> tuple[bool, str]:
        """Check whether cloud execution is allowed, configured, and reachable."""
        mode = mode_override or self.config.mode
        if mode == "local_only":
            return False, "mode=local_only"
        if not self._api_key_checker():
            return False, "missing_cloud_api_key"
        if not self._network_checker():
            return False, "offline_network"
        return True, "cloud_ready"

    def route(
        self,
        prompt: str,
        *,
        mode_override: RoutingMode | None = None,
    ) -> RouteDecision:
        """Evaluate routing rules and return a deterministic `RouteDecision`."""
        mode = mode_override or self.config.mode
        raw_prompt = prompt or ""
        cleaned_prompt = strip_control_flags(raw_prompt)
        lowered = raw_prompt.lower()

        # Explicit user override to keep prompt strictly local
        if re.search(r"(?i)(?:^|\s)--local(?=\s|$)", raw_prompt):
            cloud_ok, _ = self.can_use_cloud(mode)
            return RouteDecision(
                backend="local",
                reason="explicit_local_flag",
                cleaned_prompt=cleaned_prompt or raw_prompt.strip(),
                cloud_available=cloud_ok,
            )

        # Rule 1: local_only, missing API key, or offline -> always local
        cloud_ok, availability_reason = self.can_use_cloud(mode)
        if not cloud_ok:
            logger.info("Router selected local (%s)", availability_reason)
            return RouteDecision(
                backend="local",
                reason=availability_reason,
                cleaned_prompt=cleaned_prompt or raw_prompt.strip(),
                cloud_available=False,
            )

        # Optional cloud_first mode
        if mode == "cloud_first":
            logger.info("Router selected cloud (mode=cloud_first)")
            return RouteDecision(
                backend="cloud",
                reason="mode=cloud_first",
                cleaned_prompt=cleaned_prompt or raw_prompt.strip(),
                cloud_available=True,
            )

        # Rule 2: Escalation keyword match
        for kw in self.config.routing.cloud_escalation_keywords:
            if kw.lower() in lowered:
                reason = f"escalation_keyword:{kw}"
                logger.info("Router selected cloud (%s)", reason)
                return RouteDecision(
                    backend="cloud",
                    reason=reason,
                    cleaned_prompt=cleaned_prompt or raw_prompt.strip(),
                    cloud_available=True,
                )

        # Rule 3: Prompt length exceeds local threshold
        max_chars = self.config.routing.max_local_prompt_chars
        if len(raw_prompt) > max_chars:
            reason = f"prompt_length>{max_chars}"
            logger.info("Router selected cloud (%s)", reason)
            return RouteDecision(
                backend="cloud",
                reason=reason,
                cleaned_prompt=cleaned_prompt or raw_prompt.strip(),
                cloud_available=True,
            )

        # Rule 4: Default to local-first
        logger.info("Router selected local (default_local_first)")
        return RouteDecision(
            backend="local",
            reason="default_local_first",
            cleaned_prompt=cleaned_prompt or raw_prompt.strip(),
            cloud_available=True,
        )


def decide_route(
    prompt: str,
    config: AppConfig,
    *,
    mode_override: RoutingMode | None = None,
    network_checker: Callable[[], bool] | None = None,
    api_key_checker: Callable[[], bool] | None = None,
) -> BackendTarget:
    """Functional helper returning `'local'` or `'cloud'` directly."""
    router = HybridRouter(
        config,
        network_checker=network_checker,
        api_key_checker=api_key_checker,
    )
    return router.route(prompt, mode_override=mode_override).backend
