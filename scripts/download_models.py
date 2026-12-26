"""Download local BAZ Haitian Creole models for 100% offline use (no HF account required).

Usage:
    python scripts/download_models.py          # Core local models (~2.2 GB)
    python scripts/download_models.py --all    # Core + larger optional models (~11.1 GB total)
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.config import load_config  # noqa: E402

DEFAULT_MT_GGUF_FILE = "Hy-MT3-1.8B.i1-Q4_K_M.gguf"


def download_core() -> None:
    cfg = load_config()
    m = cfg.models

    print(f"[core 1/3] Downloading local TTS: {m.tts_local}")
    print(f"    -> {snapshot_download(repo_id=m.tts_local)}")

    print(f"[core 2/3] Downloading local ASR: {m.asr_local}")
    print(f"    -> {snapshot_download(repo_id=m.asr_local)}")

    print(f"[core 3/3] Downloading local LLM GGUF: {m.llm_local_gguf} ({m.llm_local_gguf_file})")
    print(f"    -> {hf_hub_download(repo_id=m.llm_local_gguf, filename=m.llm_local_gguf_file)}")


def download_optional() -> None:
    cfg = load_config()
    m = cfg.models

    print(f"[opt 1/3] Downloading primary ASR: {m.asr_primary}")
    print(f"    -> {snapshot_download(repo_id=m.asr_primary)}")

    print(f"[opt 2/3] Downloading MT orthography GGUF: {m.mt_orthography_gguf} ({DEFAULT_MT_GGUF_FILE})")
    print(f"    -> {hf_hub_download(repo_id=m.mt_orthography_gguf, filename=DEFAULT_MT_GGUF_FILE)}")

    print(f"[opt 3/3] Downloading full HF LLM weights: {m.llm_local_hf}")
    print(f"    -> {snapshot_download(repo_id=m.llm_local_hf)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Download local BAZ Haitian Creole models.")
    parser.add_argument(
        "--all",
        action="store_true",
        help="Also download optional larger models (whisper-large-v3-turbo, Hy-MT3 Q4_K_M GGUF, kakugo-3B-hat HF).",
    )
    parser.add_argument(
        "--optional-only",
        action="store_true",
        help="Download only the optional larger models.",
    )
    args = parser.parse_args()

    if not args.optional_only:
        download_core()
    if args.all or args.optional_only:
        download_optional()

    print("\nAll requested models are downloaded and ready for offline use!")
    print("Start BAZ locally with: python -m src.main")


if __name__ == "__main__":
    main()
