"""Download the FULL jsbeaudry/Fatiman-TTS-v2 repository and all 9 voices offline."""

from pathlib import Path
from huggingface_hub import snapshot_download

REPO_ID = "jsbeaudry/Fatiman-TTS-v2"
TARGET_DIR = Path("./models/fatiman-tts-v2")


def main() -> None:
    TARGET_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Downloading FULL {REPO_ID} into {TARGET_DIR.resolve()} ...")
    snapshot_download(
        repo_id=REPO_ID,
        local_dir=str(TARGET_DIR),
        resume_download=True,
    )
    voices_dir = TARGET_DIR / "voices"
    voices = sorted(p.name for p in voices_dir.glob("*.safetensors")) if voices_dir.exists() else []
    total_mb = sum(p.stat().st_size for p in TARGET_DIR.rglob("*") if p.is_file()) / (1024 * 1024)
    print(f"Done! Total size: {total_mb:.1f} MB")
    print(f"Downloaded voices ({len(voices)}): {voices}")


if __name__ == "__main__":
    main()
