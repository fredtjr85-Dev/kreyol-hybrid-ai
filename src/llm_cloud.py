"""Cloud LLM fallback wrapper supporting Google Gemini (`google-genai`) and OpenAI."""

from __future__ import annotations

import logging
import os
from typing import Any

from src.config import AppConfig
from src.normalizer import CREOLE_FEW_SHOT_EXAMPLES, CREOLE_SYSTEM_PROMPT

logger = logging.getLogger(__name__)


class CloudLLMError(RuntimeError):
    """Raised when cloud LLM inference fails or credentials are missing."""


class CloudCreoleLLM:
    """Cloud escalation backend sharing the canonical Haitian Creole system prompt."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._gemini_client: Any = None
        self._openai_client: Any = None

    @property
    def provider(self) -> str:
        return self.config.models.llm_cloud_provider

    @property
    def model_name(self) -> str:
        return self.config.models.llm_cloud

    def _get_gemini_client(self) -> Any:
        gemini_key = (os.getenv("GEMINI_API_KEY") or "").strip()
        google_key = (os.getenv("GOOGLE_API_KEY") or "").strip()
        api_key = google_key if (google_key and not gemini_key.startswith("AIza")) else (gemini_key or google_key)
        if not api_key:
            raise CloudLLMError("GEMINI_API_KEY (or GOOGLE_API_KEY) is not set.")
        if self._gemini_client is None:
            from google import genai  # type: ignore[import-untyped]

            self._gemini_client = genai.Client(api_key=api_key)
        return self._gemini_client

    def _get_openai_client(self) -> Any:
        api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
        if not api_key:
            raise CloudLLMError("OPENAI_API_KEY is not set.")
        if self._openai_client is None:
            from openai import OpenAI  # type: ignore[import-untyped]

            self._openai_client = OpenAI(api_key=api_key)
        return self._openai_client

    def _generate_gemini(
        self,
        prompt: str,
        history: list[dict[str, str]] | None,
        system_prompt: str,
    ) -> str:
        from google.genai import types  # type: ignore[import-untyped]

        client = self._get_gemini_client()
        contents: list[Any] = []
        turns = history[-8:] if history else CREOLE_FEW_SHOT_EXAMPLES
        for turn in turns:
            role = turn.get("role", "")
            text = (turn.get("content") or "").strip()
            if not text:
                continue
            gemini_role = "model" if role == "assistant" else "user"
            contents.append(
                types.Content(role=gemini_role, parts=[types.Part.from_text(text=text)])
            )
        contents.append(types.Content(role="user", parts=[types.Part.from_text(text=prompt)]))

        response = client.models.generate_content(
            model=self.model_name,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=min(self.config.generation.temperature, 0.65),
                top_p=self.config.generation.top_p,
                max_output_tokens=max(self.config.generation.max_new_tokens, 1024),
            ),
        )
        text = getattr(response, "text", None)
        if not text:
            raise CloudLLMError("Gemini returned an empty response.")
        return text.strip()

    def _generate_openai(
        self,
        prompt: str,
        history: list[dict[str, str]] | None,
        system_prompt: str,
    ) -> str:
        client = self._get_openai_client()
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        turns = history[-8:] if history else CREOLE_FEW_SHOT_EXAMPLES
        for turn in turns:
            role = turn.get("role", "")
            text = (turn.get("content") or "").strip()
            if role in ("user", "assistant") and text:
                messages.append({"role": role, "content": text})
        messages.append({"role": "user", "content": prompt})

        completion = client.chat.completions.create(
            model=self.model_name,
            messages=messages,
            temperature=min(self.config.generation.temperature, 0.65),
            top_p=self.config.generation.top_p,
            max_tokens=max(self.config.generation.max_new_tokens, 1024),
        )
        content = completion.choices[0].message.content
        if not content:
            raise CloudLLMError("OpenAI returned an empty response.")
        return content.strip()

    def _generate_groq(
        self,
        prompt: str,
        history: list[dict[str, str]] | None,
        system_prompt: str,
    ) -> str:
        import json
        import urllib.request

        api_key = (os.getenv("GROQ_API_KEY") or "").strip()
        if not api_key:
            raise CloudLLMError("GROQ_API_KEY is not set.")

        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        turns = history[-8:] if history else CREOLE_FEW_SHOT_EXAMPLES
        for turn in turns:
            role = turn.get("role", "")
            text = (turn.get("content") or "").strip()
            if role in ("user", "assistant") and text:
                messages.append({"role": role, "content": text})
        messages.append({"role": "user", "content": prompt})

        model_id = (
            self.model_name
            if any(tok in self.model_name for tok in ("gpt-oss", "qwen", "llama", "mixtral", "gemma"))
            else self.config.models.llm_groq
        )
        payload = json.dumps(
            {
                "model": model_id,
                "messages": messages,
                "temperature": min(self.config.generation.temperature, 0.65),
                "top_p": self.config.generation.top_p,
                "max_tokens": max(self.config.generation.max_new_tokens, 1024),
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/chat/completions",
            data=payload,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "kreyol-hybrid-ai/1.0",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=25.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        content = data["choices"][0]["message"]["content"]
        if not content:
            raise CloudLLMError("Groq returned an empty response.")
        return str(content).strip()

    def generate(
        self,
        prompt: str,
        *,
        history: list[dict[str, str]] | None = None,
        system_prompt: str = CREOLE_SYSTEM_PROMPT,
    ) -> str:
        """Generate a Haitian Creole response from the configured cloud provider."""
        logger.info("Dispatching prompt to cloud provider=%s model=%s", self.provider, self.model_name)
        try:
            if self.provider == "openai":
                return self._generate_openai(prompt, history, system_prompt)
            if self.provider == "groq":
                return self._generate_groq(prompt, history, system_prompt)
            return self._generate_gemini(prompt, history, system_prompt)
        except CloudLLMError:
            raise
        except Exception as exc:
            raise CloudLLMError(f"Cloud LLM request failed ({self.provider}): {exc}") from exc
