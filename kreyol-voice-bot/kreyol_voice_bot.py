"""Python drop-in wrapper for zero-cost Haitian Creole voice chatbot.

Pipeline:
  STT: Groq Whisper (whisper-large-v3-turbo, language="ht")
  LLM: Groq (configurable via GROQ_LLM_MODEL) or Google Gemini (configurable via GEMINI_LLM_MODEL)
  TTS: Giggy API (12s timeout) -> automatic fallback to local Fatiman-TTS-v2 CPU server (45s timeout)
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

import httpx
from dotenv import load_dotenv
from groq import Groq

load_dotenv(override=True)
logger = logging.getLogger("kreyol_voice_bot")
logging.basicConfig(level=logging.INFO)

FALLBACK_STATUS_CODES = {402, 429, 500, 502, 503, 504}


class KreyolVoiceBot:
    def __init__(self) -> None:
        self.llm_provider = os.getenv("LLM_PROVIDER", "groq").lower()
        self.tts_provider = os.getenv("TTS_PROVIDER", "auto").lower()

        self.groq_api_key = os.getenv("GROQ_API_KEY")
        self.groq = Groq(api_key=self.groq_api_key) if self.groq_api_key else None
        self.groq_stt_model = os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")
        self.groq_llm_model = os.getenv("GROQ_LLM_MODEL", "llama-3.3-70b-versatile")

        self.gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        self.gemini_llm_model = os.getenv("GEMINI_LLM_MODEL", "gemini-2.5-flash")

        self.giggy_key = os.getenv("GIGGY_API_KEY")
        self.giggy_voice_id = os.getenv("GIGGY_VOICE_ID")
        self.fatiman_url = os.getenv("FATIMAN_API_URL", "http://localhost:8000/tts")
        self.fatiman_voice = os.getenv("FATIMAN_VOICE", "female1")

        self.system_prompt = (
            "Ou se yon asistan vokal itil ki pale Kreyòl Ayisyen natirèl. "
            "Reponn kout, klè, ak nan yon ton konvèsasyon (1 a 3 fraz max) "
            "paske repons ou pral li awotvwa. Ekri chif yo an lèt."
        )

    def transcribe(self, audio_path: str, language: str = "ht") -> str:
        if self.groq is None:
            raise RuntimeError("GROQ_API_KEY is not set.")
        with open(audio_path, "rb") as audio_file:
            result = self.groq.audio.transcriptions.create(
                file=(Path(audio_path).name, audio_file.read()),
                model=self.groq_stt_model,
                language=language,
                response_format="text",
            )
        return str(result).strip()

    def think(self, user_text: str, history: list[dict] | None = None) -> str:
        history = history or []

        if self.llm_provider == "gemini":
            from google import genai
            from google.genai import types

            if not self.gemini_key:
                raise RuntimeError("GEMINI_API_KEY is not set.")
            client = genai.Client(api_key=self.gemini_key)
            contents = [f"{m['role']}: {m['content']}" for m in history]
            contents.append(f"user: {user_text}")
            response = client.models.generate_content(
                model=self.gemini_llm_model,
                contents="\n".join(contents),
                config=types.GenerateContentConfig(
                    system_instruction=self.system_prompt,
                    temperature=0.6,
                ),
            )
            return (response.text or "").strip()

        if self.groq is None:
            raise RuntimeError("GROQ_API_KEY is not set.")
        messages = [{"role": "system", "content": self.system_prompt}]
        messages.extend(history)
        messages.append({"role": "user", "content": user_text})

        completion = self.groq.chat.completions.create(
            model=self.groq_llm_model,
            messages=messages,
            temperature=0.6,
            max_tokens=180,
        )
        return (completion.choices[0].message.content or "").strip()

    def _speak_giggy(self, text: str) -> bytes:
        url = "https://api.giggy.ai/v1/text-to-speech"
        headers = {
            "xi-api-key": self.giggy_key or "",
            "Authorization": f"Bearer {self.giggy_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "text": text,
            "voice_id": self.giggy_voice_id,
            "model": "giggyspeech",
        }
        with httpx.Client(timeout=12.0) as client:
            r = client.post(url, headers=headers, json=payload)
            if r.status_code in FALLBACK_STATUS_CODES:
                retry_after = r.headers.get("Retry-After") or r.headers.get("RateLimit-Reset")
                raise RuntimeError(
                    f"Giggy HTTP {r.status_code} (retry_after={retry_after}): {r.text[:200]}"
                )
            r.raise_for_status()
            return r.content

    def _speak_fatiman(self, text: str) -> bytes:
        with httpx.Client(timeout=45.0) as client:
            r = client.post(
                self.fatiman_url,
                json={"text": text, "voice": self.fatiman_voice},
            )
            r.raise_for_status()
            return r.content

    def speak(self, text: str, output_path: str = "reply.wav") -> tuple[str, str]:
        if self.tts_provider == "fatiman":
            audio_bytes = self._speak_fatiman(text)
            Path(output_path).write_bytes(audio_bytes)
            return output_path, "fatiman"

        if self.tts_provider == "giggy":
            audio_bytes = self._speak_giggy(text)
            Path(output_path).write_bytes(audio_bytes)
            return output_path, "giggy"

        try:
            audio_bytes = self._speak_giggy(text)
            Path(output_path).write_bytes(audio_bytes)
            return output_path, "giggy"
        except (httpx.HTTPError, RuntimeError, TimeoutError) as exc:
            logger.warning("Giggy TTS failed (%s). Falling back to local Fatiman-TTS-v2.", exc)
            audio_bytes = self._speak_fatiman(text)
            Path(output_path).write_bytes(audio_bytes)
            return output_path, "fatiman-fallback"

    def chat_voice(self, input_audio: str, output_audio: str = "reply.wav") -> dict:
        user_text = self.transcribe(input_audio)
        reply_text = self.think(user_text)
        audio_out, tts_used = self.speak(reply_text, output_audio)
        return {
            "user_text": user_text,
            "reply_text": reply_text,
            "audio_path": audio_out,
            "tts_provider_used": tts_used,
        }


if __name__ == "__main__":
    bot = KreyolVoiceBot()
    print(bot.chat_voice("user_input.wav", "bot_reply.wav"))
