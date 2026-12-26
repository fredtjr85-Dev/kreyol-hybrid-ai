"""Download all local BAZ Haitian Creole models for 100% offline use (no HF account required).

Usage:
    python scripts/download_models.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.config import load_config  # noqa: E402


def main() -> None:
    cfg = load_config()
    m = cfg.models

    print(f"1/3 Downloading local TTS: {m.tts_local}")
    tts_dir = snapshot_download(repo_id=m.tts_local)
    print(f"    -> {tts_dir}")

    print(f"2/3 Downloading local ASR: {m.asr_local}")
    asr_dir = snapshot_download(repo_id=m.asr_local)
    print(f"    -> {asr_dir}")

    print(f"3/3 Downloading local LLM GGUF: {m.llm_local_gguf} ({m.llm_local_gguf_file})")
    gguf_path = hf_hub_download(repo_id=m.llm_local_gguf, filename=m.llm_local_gguf_file)
    print(f"    -> {gguf_path}")

    print("\nAll local models are downloaded and ready for offline use!")
    print("Start BAZ locally with: python -m src.main")


if __name__ == "__main__":
    main()
