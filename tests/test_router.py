"""Unit tests for the deterministic HybridRouter (Section 5 Step 3 & Section 6)."""

from __future__ import annotations

from src.config import AppConfig
from src.router import HybridRouter, decide_route


def test_local_only_mode_always_routes_local() -> None:
    cfg = AppConfig(mode="local_only")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)

    decision = router.route("Ekri kòd Python pou yon sèvè web --cloud " + ("a" * 700))
    assert decision.backend == "local"
    assert decision.reason == "mode=local_only"
    assert decision.cloud_available is False


def test_offline_network_forces_local() -> None:
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: False, api_key_checker=lambda: True)

    decision = router.route("Ekri kòd Python pou kalkile fibonachi")
    assert decision.backend == "local"
    assert decision.reason == "offline_network"
    assert decision.cloud_available is False


def test_missing_api_key_gracefully_routes_local() -> None:
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: False)

    decision = router.route("Analize done sa yo --cloud " + ("x" * 700))
    assert decision.backend == "local"
    assert decision.reason == "missing_cloud_api_key"
    assert decision.cloud_available is False


def test_escalation_keywords_route_to_cloud() -> None:
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)

    for prompt in [
        "Tanpri ekri kòd Python pou triye yon lis",
        "Chèche sou entènèt dènye nouvèl sou Ayiti",
        "Analize tèks sa a pou mwen",
        "Ki kapital Ayiti? --cloud",
    ]:
        decision = router.route(prompt)
        assert decision.backend == "cloud", f"Expected cloud for: {prompt}"
        assert decision.reason.startswith("escalation_keyword:")
        assert "--cloud" not in decision.cleaned_prompt


def test_prompt_exceeding_max_chars_routes_to_cloud() -> None:
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)

    long_prompt = "Bonjou zanmi mwen " * 40  # > 600 chars
    assert len(long_prompt) > cfg.routing.max_local_prompt_chars

    decision = router.route(long_prompt)
    assert decision.backend == "cloud"
    assert decision.reason == "prompt_length>600"


def test_simple_short_prompt_defaults_to_local() -> None:
    cfg = AppConfig(mode="local_first")
    backend = decide_route(
        "Bonjou! Kijan ou ye jodi a?",
        cfg,
        network_checker=lambda: True,
        api_key_checker=lambda: True,
    )
    assert backend == "local"


def test_explicit_local_flag_overrides_cloud_keywords() -> None:
    cfg = AppConfig(mode="local_first")
    router = HybridRouter(cfg, network_checker=lambda: True, api_key_checker=lambda: True)

    decision = router.route("Ekri kòd senp --local")
    assert decision.backend == "local"
    assert decision.reason == "explicit_local_flag"
    assert "--local" not in decision.cleaned_prompt
