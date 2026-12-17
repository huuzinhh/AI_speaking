import asyncio
import logging
import time
from fastapi import WebSocket

from app.config import Settings
from app.llm.gemini_client import GeminiStreamingClient, SentenceChunker
from app.prompts import build_system_prompt
from app.tts.edge_tts_client import EdgeTTSClient

logger = logging.getLogger("ai_speaking.session")


class SessionManager:
    """Manages a single WebSocket speaking session, latency logs, and barge-in."""

    def __init__(self, websocket: WebSocket, settings: Settings) -> None:
        self.ws = websocket
        self.settings = settings
        self.level = "B1"
        self.topic = "free_talk"
        self.history: list[dict[str, str]] = []
        self._active_task: asyncio.Task | None = None
        self._tts = EdgeTTSClient(voice=settings.tts_voice)
        self._llm: GeminiStreamingClient | None = None

    def _get_llm(self) -> GeminiStreamingClient:
        if self._llm is None:
            self._llm = GeminiStreamingClient(
                api_key=self.settings.gemini_api_key,
                model=self.settings.gemini_model,
            )
        return self._llm

    async def cancel_active_response(self) -> None:
        """Cancel any in-flight LLM/TTS streaming task (used for barge-in)."""
        if self._active_task and not self._active_task.done():
            self._active_task.cancel()
            try:
                await self._active_task
            except asyncio.CancelledError:
                pass
            self._active_task = None
            logger.info("Barge-in: cancelled active AI response.")

    def start_response(self, user_text: str) -> None:
        """Start streaming LLM + TTS response in the background."""
        self._active_task = asyncio.create_task(self._run_pipeline(user_text))

    async def _run_pipeline(self, user_text: str) -> None:
        t_start = time.perf_counter()
        llm_first_ms: float | None = None
        tts_first_ms: float | None = None

        self.history.append({"role": "user", "content": user_text})
        # Keep recent 16 turns in context for low latency
        recent_history = self.history[-16:]

        try:
            await self.ws.send_json({"type": "status", "status": "thinking"})
            llm = self._get_llm()
            system_prompt = build_system_prompt(self.level, self.topic)
            chunker = SentenceChunker()
            full_reply_parts: list[str] = []
            speaking_started = False

            async def synthesize_and_send(sentence: str) -> None:
                nonlocal tts_first_ms, speaking_started
                if not speaking_started:
                    speaking_started = True
                    await self.ws.send_json({"type": "status", "status": "speaking"})
                audio_bytes = await self._tts.synthesize_sentence(sentence)
                if audio_bytes:
                    if tts_first_ms is None:
                        tts_first_ms = (time.perf_counter() - t_start) * 1000
                    await self.ws.send_bytes(audio_bytes)

            async for token in llm.stream_reply(system_prompt, recent_history):
                if llm_first_ms is None:
                    llm_first_ms = (time.perf_counter() - t_start) * 1000
                full_reply_parts.append(token)
                await self.ws.send_json({"type": "ai_text_delta", "text": token})

                for sentence in chunker.feed(token):
                    await synthesize_and_send(sentence)

            if remainder := chunker.flush():
                await synthesize_and_send(remainder)

            full_reply = "".join(full_reply_parts).strip()
            if full_reply:
                self.history.append({"role": "assistant", "content": full_reply})

            total_ms = (time.perf_counter() - t_start) * 1000
            logger.info(
                "Turn latency | llm_first=%.0fms | tts_first=%.0fms | total=%.0fms",
                llm_first_ms or 0,
                tts_first_ms or 0,
                total_ms,
            )
            await self.ws.send_json(
                {
                    "type": "latency",
                    "llm_first_token_ms": round(llm_first_ms or 0),
                    "tts_first_audio_ms": round(tts_first_ms or 0),
                    "total_ms": round(total_ms),
                }
            )
            await self.ws.send_json({"type": "ai_text_done", "text": full_reply})
            await self.ws.send_json({"type": "status", "status": "listening"})

        except asyncio.CancelledError:
            await self.ws.send_json({"type": "status", "status": "listening"})
            raise
        except ValueError as exc:
            await self.ws.send_json({"type": "error", "message": str(exc)})
            await self.ws.send_json({"type": "status", "status": "listening"})
        except Exception as exc:
            logger.exception("Pipeline error")
            await self.ws.send_json(
                {"type": "error", "message": f"AI service error: {exc}"}
            )
            await self.ws.send_json({"type": "status", "status": "listening"})
