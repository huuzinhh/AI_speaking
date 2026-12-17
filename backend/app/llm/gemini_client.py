import re
from typing import AsyncGenerator
from google import genai
from google.genai import types

SENTENCE_END_RE = re.compile(r"(?<=[.!?])\s+")


class SentenceChunker:
    """Buffers streamed LLM tokens and yields complete sentences for low-latency TTS."""

    def __init__(self) -> None:
        self._buffer = ""

    def feed(self, token: str) -> list[str]:
        self._buffer += token
        sentences: list[str] = []
        parts = SENTENCE_END_RE.split(self._buffer)
        if len(parts) > 1:
            for part in parts[:-1]:
                cleaned = part.strip()
                if cleaned:
                    sentences.append(cleaned)
            self._buffer = parts[-1]
        return sentences

    def flush(self) -> str | None:
        cleaned = self._buffer.strip()
        self._buffer = ""
        return cleaned if cleaned else None


class GeminiStreamingClient:
    """Async streaming client for Google Gemini API."""

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        if not api_key or api_key == "your_gemini_api_key_here":
            raise ValueError("GEMINI_API_KEY is missing. Please set it in .env.")
        self._client = genai.Client(api_key=api_key)
        self._model = model

    async def stream_reply(
        self,
        system_prompt: str,
        history: list[dict[str, str]],
    ) -> AsyncGenerator[str, None]:
        """Stream text tokens from Gemini given conversation history."""
        contents: list[types.Content] = []
        for msg in history:
            role = "user" if msg["role"] == "user" else "model"
            contents.append(
                types.Content(role=role, parts=[types.Part.from_text(text=msg["content"])])
            )

        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=0.7,
            max_output_tokens=220,
            thinking_config=types.ThinkingConfig(thinking_budget=0),
        )

        models_to_try = [self._model]
        for fallback in ("gemini-2.5-flash-lite", "gemini-3.8-flash"):
            if fallback not in models_to_try:
                models_to_try.append(fallback)

        last_exc: Exception | None = None
        for model_name in models_to_try:
            try:
                response_stream = await self._client.aio.models.generate_content_stream(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                async for chunk in response_stream:
                    if chunk.text:
                        yield chunk.text
                return
            except Exception as exc:
                err_str = str(exc)
                if "503" in err_str or "UNAVAILABLE" in err_str or "404" in err_str or "NOT_FOUND" in err_str:
                    last_exc = exc
                    continue
                raise

        if last_exc is not None:
            raise last_exc
