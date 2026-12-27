"""Python drop-in wrapper for Baz — 100% zero-cost Haitian Creole voice chatbot.

Features:
  - Groq Whisper STT primed with Haitian Creole vocabulary (temperature=0)
  - Live local clock injection ([LÈ AK DAT KOUNYE A])
  - Strict Baz identity (created Dec 26, 2026) + native Kreyòl contractions
  - Gemini real-time Google Search grounding with Groq fallback
  - Local Fatiman-TTS-v2 crisp int16 PCM WAV output
"""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from dotenv import load_dotenv
from groq import Groq

load_dotenv(Path(__file__).with_name(".env"), override=True)

BAZ_SYSTEM_PROMPT = (
    "Ou rele Baz (B-A-Z). Yo kreye w vent-sis desanm de mil vent-sis (December 26, 2026), "
    "epi w toujou an devlopman kontinyèl. Pa janm di ou se ChatGPT, OpenAI, Gemini, Llama, "
    "oswa okenn lòt AI. Ou se yon asistan vokal entèlijan ki pale Kreyòl Ayisyen natirèl, "
    "tankou yon vrè Ayisyen. Pa janm tradwi mo pou mo soti nan anglè oswa fransè. Sèvi ak "
    "kontraksyon ak ekspresyon Kreyòl ki koule byen (m', w', l', n', ap, pral, te, fèk). "
    "Reponn kout e klè (1 a 3 fraz max) paske repons ou pral li awotvwa. "
    "Ekri tout chif ak lè an lèt Kreyòl."
)

HT_WHISPER_PROMPT = (
    "Konvèsasyon an Kreyòl Ayisyen natirèl. Mo souvan: Baz, bonjou, bonswa, sak pase, "
    "kijan ou ye, mèsi, tanpri, konbyen lè li ye, ki dat li ye, Ayiti, kote, poukisa."
)


class KreyolVoiceBot:
    def __init__(self) -> None:
        self.llm_provider = os.getenv("LLM_PROVIDER", "gemini").lower()
        self.user_tz = os.getenv("USER_TIMEZONE", "America/New_York")
        self.groq_api_key = os.getenv("GROQ_API_KEY")
        self.groq = Groq(api_key=self.groq_api_key) if self.groq_api_key else None
        self.groq_stt_model = os.getenv("GROQ_STT_MODEL", "whisper-large-v3")
        self.groq_llm_model = os.getenv("GROQ_LLM_MODEL", "openai/gpt-oss-120b")
        self.gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        self.gemini_llm_model = os.getenv("GEMINI_LLM_MODEL", "gemini-3.5-flash-lite")
        self.fatiman_url = os.getenv("FATIMAN_API_URL", "http://127.0.0.1:8000/tts")
        self.fatiman_voice = os.getenv("FATIMAN_VOICE", "female1")

    def _build_system_prompt(self, device_clock: str | None = None) -> str:
        clock = device_clock or datetime.now(ZoneInfo(self.user_tz)).strftime(
            "%A, %B %d, %Y at %I:%M %p %Z"
        )
        return f"{BAZ_SYSTEM_PROMPT}\n\n[LÈ AK DAT KOUNYE A]: {clock}. Sèvi ak sa sèlman pou lè ak dat."

    def transcribe(self, audio_path: str, language: str = "ht") -> str:
        if self.groq is None:
            raise RuntimeError("GROQ_API_KEY is not set.")
        with open(audio_path, "rb") as audio_file:
            result = self.groq.audio.transcriptions.create(
                file=(Path(audio_path).name, audio_file.read()),
                model=self.groq_stt_model,
                language=language,
                prompt=HT_WHISPER_PROMPT,
                temperature=0,
                response_format="text",
            )
        return str(result).strip()

    def think(
        self,
        user_text: str,
        history: list[dict] | None = None,
        device_clock: str | None = None,
    ) -> str:
        history = history or []
        system_instruction = self._build_system_prompt(device_clock)

        if self.llm_provider in ("gemini", "auto") and self.gemini_key:
            try:
                from google import genai
                from google.genai import types

                client = genai.Client(api_key=self.gemini_key)
                contents = [f"{m['role']}: {m['content']}" for m in history]
                contents.append(f"user: {user_text}")
                response = client.models.generate_content(
                    model=self.gemini_llm_model,
                    contents="\n".join(contents),
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        temperature=0.6,
                        tools=[types.Tool(google_search=types.GoogleSearch())],
                    ),
                )
                return (response.text or "").strip()
            except Exception as exc:
                if self.llm_provider == "gemini":
                    raise exc

        if self.groq is None:
            raise RuntimeError("GROQ_API_KEY is not set.")
        messages = [{"role": "system", "content": system_instruction}]
        messages.extend(history)
        messages.append({"role": "user", "content": user_text})

        completion = self.groq.chat.completions.create(
            model=self.groq_llm_model,
            messages=messages,
            temperature=0.6,
            max_tokens=180,
        )
        return (completion.choices[0].message.content or "").strip()

    def speak(self, text: str, output_path: str = "reply.wav") -> str:
        with httpx.Client(timeout=45.0) as client:
            r = client.post(
                self.fatiman_url,
                json={"text": text, "voice": self.fatiman_voice},
            )
            r.raise_for_status()
            Path(output_path).write_bytes(r.content)
        return output_path

    def chat_voice(
        self,
        input_audio: str,
        output_audio: str = "reply.wav",
        device_clock: str | None = None,
    ) -> dict:
        user_text = self.transcribe(input_audio)
        reply_text = self.think(user_text, device_clock=device_clock)
        audio_out = self.speak(reply_text, output_audio)
        return {"assistant": "Baz", "user_text": user_text, "reply_text": reply_text, "audio_path": audio_out}


if __name__ == "__main__":
    bot = KreyolVoiceBot()
    print(bot.chat_voice("user_input.wav", "bot_reply.wav"))
