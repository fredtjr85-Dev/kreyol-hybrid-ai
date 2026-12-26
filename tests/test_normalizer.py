"""Unit tests for Haitian Creole normalization and MMS-TTS vocabulary preparation."""

from __future__ import annotations

from src.normalizer import (
    CREOLE_SYSTEM_PROMPT,
    normalize_for_display,
    normalize_for_tts,
    number_to_creole,
)

MMS_HAT_VOCAB = set(" '-abcdefghijlmnoprstuvwyz|àèò—k")


def test_canonical_creole_system_prompt() -> None:
    assert "Kreyòl Ayisyen estanda (òtograf IPN)" in CREOLE_SYSTEM_PROMPT
    assert "TTS" in CREOLE_SYSTEM_PROMPT


def test_strip_markdown_and_expand_abbreviations() -> None:
    raw = (
        "## Bonjou!\n"
        "**Dr. Jean** di `IA` ap ede 100% nan travay la, egz. lekti elatriye.\n"
        "- Men yon [lyen](https://example.com)\n"
        "```python\nprint('bonjou')\n```"
    )
    cleaned = normalize_for_tts(raw, for_mms_vocab=False)
    assert "**" not in cleaned
    assert "##" not in cleaned
    assert "`" not in cleaned
    assert "https://example.com" not in cleaned
    assert "Doktè Jean" in cleaned
    assert "entèlijans atifisyèl" in cleaned
    assert "pousan" in cleaned
    assert "egzanp" in cleaned
    assert "Men kòd la anba a." in cleaned


def test_mms_vocab_projection_preserves_ipn_diacritics() -> None:
    text = "Bonjou! Èske w pale Kreyòl Ayisyen? Mwen gen 25 goud ak 100% kè kontan — mèsi!"
    mms_text = normalize_for_tts(text, for_mms_vocab=True)
    assert "èske" in mms_text
    assert "kreyòl" in mms_text
    assert "mèsi" in mms_text
    assert "vennsenk" in mms_text
    assert "san pousan" in mms_text
    invalid_chars = set(mms_text) - MMS_HAT_VOCAB
    assert not invalid_chars, f"Found non-MMS characters: {invalid_chars}"


def test_number_to_creole_basics() -> None:
    assert number_to_creole(0) == "zewo"
    assert number_to_creole(7) == "sèt"
    assert number_to_creole(15) == "kenz"
    assert number_to_creole(21) == "venteyen"
    assert number_to_creole(100) == "san"
    assert number_to_creole(2026) == "de mil vennsis"


def test_normalize_for_display_collapses_extra_newlines() -> None:
    assert normalize_for_display("  Bonjou\n\n\n\nAyiti  ") == "Bonjou\n\nAyiti"


def test_strip_thinking_blocks_for_granite_models() -> None:
    raw = "<think>Plan a polite Creole greeting.</think> Bonjou! Kijan ou ye jodi a?"
    assert normalize_for_display(raw) == "Bonjou! Kijan ou ye jodi a?"
    assert normalize_for_tts(raw) == "Bonjou! Kijan ou ye jodi a?"

