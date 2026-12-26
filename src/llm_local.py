"""Local LLM wrapper for Haitian Creole (`Deemug/kakugo-3B-hat-GGUF` & `ptrdvn/kakugo-3B-hat`).

Prefers fast quantized GGUF inference via `llama-cpp-python`, and transparently
falls back to Hugging Face `transformers` if GGUF loading is unavailable.
"""

from __future__ import annotations

import logging
import threading
from typing import Any

from src.config import AppConfig
from src.normalizer import CREOLE_FEW_SHOT_EXAMPLES, CREOLE_SYSTEM_PROMPT

logger = logging.getLogger(__name__)


class LocalLLMError(RuntimeError):
    """Raised when local LLM inference fails."""


class LocalCreoleLLM:
    """Thread-safe lazy loader for local Kreyòl Ayisyen LLM inference."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._backend_kind: str | None = None  # "gguf" or "transformers"
        self._llama: Any = None
        self._hf_model: Any = None
        self._hf_tokenizer: Any = None
        self._lock = threading.Lock()

    @property
    def is_loaded(self) -> bool:
        return self._backend_kind is not None

    @property
    def active_model_name(self) -> str:
        if self._backend_kind == "gguf":
            return f"{self.config.models.llm_local_gguf}/{self.config.models.llm_local_gguf_file}"
        if self._backend_kind == "transformers":
            return self.config.models.llm_local_hf
        return self.config.models.llm_local_gguf

    def _build_messages(
        self,
        prompt: str,
        history: list[dict[str, str]] | None = None,
        system_prompt: str = CREOLE_SYSTEM_PROMPT,
    ) -> list[dict[str, str]]:
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        if history:
            for turn in history[-8:]:
                role = turn.get("role", "")
                content = (turn.get("content") or "").strip()
                if role in ("user", "assistant") and content:
                    messages.append({"role": role, "content": content})
        else:
            # Anchor natural spoken Haitian Creole cadence on first turn
            messages.extend(CREOLE_FEW_SHOT_EXAMPLES)
        messages.append({"role": "user", "content": prompt})
        return messages

    def _load_gguf(self) -> None:
        from llama_cpp import Llama  # type: ignore[import-untyped]

        repo_id = self.config.models.llm_local_gguf
        filename = self.config.models.llm_local_gguf_file
        logger.info("Loading local GGUF model '%s' (%s)", repo_id, filename)
        self._llama = Llama.from_pretrained(
            repo_id=repo_id,
            filename=filename,
            n_ctx=self.config.generation.n_ctx,
            n_threads=self.config.generation.n_threads,
            n_gpu_layers=self.config.generation.n_gpu_layers,
            verbose=False,
        )
        self._backend_kind = "gguf"

    def _load_transformers(self) -> None:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        model_id = self.config.models.llm_local_hf
        device = "cuda" if torch.cuda.is_available() else "cpu"
        dtype = torch.float16 if device == "cuda" else torch.float32
        logger.info("Loading local Transformers model '%s' on %s", model_id, device)
        self._hf_tokenizer = AutoTokenizer.from_pretrained(model_id)
        self._hf_model = AutoModelForCausalLM.from_pretrained(
            model_id,
            dtype=dtype,
            device_map="auto" if device == "cuda" else None,
        )
        if device == "cpu":
            self._hf_model.to("cpu")
        self._hf_model.eval()
        self._backend_kind = "transformers"

    def _ensure_loaded(self) -> None:
        if self.is_loaded:
            return
        with self._lock:
            if self.is_loaded:
                return
            gguf_error: Exception | None = None
            if self.config.generation.prefer_gguf:
                try:
                    self._load_gguf()
                    return
                except Exception as exc:
                    gguf_error = exc
                    logger.warning(
                        "GGUF local backend unavailable (%s); falling back to transformers '%s'",
                        exc,
                        self.config.models.llm_local_hf,
                    )
            try:
                self._load_transformers()
            except Exception as exc:
                raise LocalLLMError(
                    f"Failed to load local LLM (GGUF error: {gguf_error}; HF error: {exc})"
                ) from exc

    def ensure_loaded(self) -> None:
        """Load the local model into memory once (safe to call repeatedly)."""
        self._ensure_loaded()

    def generate(
        self,
        prompt: str,
        *,
        history: list[dict[str, str]] | None = None,
        system_prompt: str = CREOLE_SYSTEM_PROMPT,
    ) -> str:
        """Generate a Haitian Creole response using the local model."""
        self._ensure_loaded()
        messages = self._build_messages(prompt, history=history, system_prompt=system_prompt)

        with self._lock:
            if self._backend_kind == "gguf":
                try:
                    result = self._llama.create_chat_completion(
                        messages=messages,
                        max_tokens=self.config.generation.max_new_tokens,
                        temperature=self.config.generation.temperature,
                        top_p=self.config.generation.top_p,
                        repeat_penalty=self.config.generation.repeat_penalty,
                    )
                    content = result["choices"][0]["message"]["content"]
                    return (content or "").strip()
                except Exception as exc:
                    raise LocalLLMError(f"GGUF inference error: {exc}") from exc

            if self._backend_kind == "transformers":
                try:
                    import torch

                    if hasattr(self._hf_tokenizer, "apply_chat_template"):
                        formatted = self._hf_tokenizer.apply_chat_template(
                            messages,
                            tokenize=False,
                            add_generation_prompt=True,
                        )
                    else:
                        formatted = "\n".join(
                            f"{m['role'].capitalize()}: {m['content']}" for m in messages
                        ) + "\nAssistant:"

                    inputs = self._hf_tokenizer(formatted, return_tensors="pt")
                    device = next(self._hf_model.parameters()).device
                    inputs = {k: v.to(device) for k, v in inputs.items()}
                    input_len = inputs["input_ids"].shape[1]

                    with torch.no_grad():
                        output_ids = self._hf_model.generate(
                            **inputs,
                            max_new_tokens=self.config.generation.max_new_tokens,
                            temperature=self.config.generation.temperature,
                            top_p=self.config.generation.top_p,
                            repetition_penalty=self.config.generation.repeat_penalty,
                            do_sample=self.config.generation.temperature > 0,
                            pad_token_id=self._hf_tokenizer.eos_token_id,
                        )
                    new_tokens = output_ids[0][input_len:]
                    return self._hf_tokenizer.decode(new_tokens, skip_special_tokens=True).strip()
                except Exception as exc:
                    raise LocalLLMError(f"Transformers inference error: {exc}") from exc

        raise LocalLLMError("No local LLM backend loaded.")
