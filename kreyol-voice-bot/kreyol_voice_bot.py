"""Python drop-in wrapper for 100% zero-cost Haitian Creole voice chatbot (Baz).

Pipeline:
  STT: Groq Whisper (whisper-large-v3, language="ht") — free tier
  LLM: Gemini (google_search real-time web grounding) -> Groq fallback -> offline Kreyòl
  TTS: Local jsbeaudry/Fatiman-TTS-v2 CPU FastAPI server — unlimited, $0 forever
"""

from __future__ import annotations

import os
from pathlib import Path

import httpx
from dotenv import load_dotenv
from groq import Groq

load_dotenv(Path(__file__).with_name(".env"), override=True)

BAZ_SYSTEM_PROMPT = (
    "Ou rele Baz (B-A-Z). Ou se yon asistan vokal entèlijan ki pale Kreyòl Ayisyen natirèl. "
    "Yo te kreye ou nan dat vennsiz desanm demil venns-sis (December 26, 2026), e ou toujou anba devlopman kontinyèl. "
    "PA JANM di ou se ChatGPT, OpenAI, Gemini, Llama, oswa nenpòt lòt modèl. "
    "Ou gen aksè konplè nan entènèt ak done an tan reyèl lè ou sou entènèt. "
    "Reponn kout, klè, ak nan yon ton konvèsasyon (1 a 3 fraz max) paske repons ou pral li awotvwa. "
    "Ekri chif yo an lèt."
)


class KreyolVoiceBot:
    def __init__(self) -> None:
        self.llm_provider = os.getenv("LLM_PROVIDER", "gemini").lower()

        self.groq_api_key = os.getenv("GROQ_API_KEY")
        self.groq = Groq(api_key=self.groq_api_key) if self.groq_api_key else None
        self.groq_stt_model = os.getenv("GROQ_STT_MODEL", "whisper-large-v3")
        self.groq_llm_model = os.getenv("GROQ_LLM_MODEL", "openai/gpt-oss-120b")

        self.gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        self.gemini_llm_model = os.getenv("GEMINI_LLM_MODEL", "gemini-3.5-flash-lite")

        self.fatiman_url = os.getenv("FATIMAN_API_URL", "http://localhost:8000/tts")
        self.fatiman_voice = os.getenv("FATIMAN_VOICE", "female1")
        self.system_prompt = BAZ_SYSTEM_PROMPT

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

    def _think_gemini_live(self, user_text: str, history: list[dict]) -> str:
        """Uses Gemini with real-time Google Search grounding."""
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
                tools=[types.Tool(google_search=types.GoogleSearch())],
            ),
        )
        return (response.text or "").strip()

    def _think_groq(self, user_text: str, history: list[dict]) -> str:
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

    def think(self, user_text: str, history: list[dict] | None = None) -> str:
        history = history or []
        try:
            if self.llm_provider in ("gemini", "auto") and self.gemini_key:
                try:
                    return self._think_gemini_live(user_text, history)
                except Exception:
                    return self._think_groq(user_text, history)
            return self._think_groq(user_text, history)
        except Exception:
            return (
                "Mwen se Baz. Kounye a mwen pa gen koneksyon entènèt, "
                "men mwen pare pou ede ou depi koneksyon an tounen."
            )

    def speak(self, text: str, output_path: str = "reply.wav") -> str:
        with httpx.Client(timeout=45.0) as client:
            r = client.post(
                self.fatiman_url,
                json={"text": text, "voice": self.fatiman_voice},
            )
            r.raise_for_status()
            Path(output_path).write_bytes(r.content)
        return output_path

    def chat_voice(self, input_audio: str, output_audio: str = "reply.wav") -> dict:
        user_text = self.transcribe(input_audio)
        reply_text = self.think(user_text)
        audio_out = self.speak(reply_text, output_audio)
        return {
            "assistant": "Baz",
            "user_text": user_text,
            "reply_text": reply_text,
            "audio_path": audio_out,
        }


if __name__ == "__main__":
    bot = KreyolVoiceBot()
    print(bot.chat_voice("user_input.wav", "bot_reply.wav"))
