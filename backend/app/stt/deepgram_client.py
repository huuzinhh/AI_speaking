import asyncio
import json
from typing import Awaitable, Callable
import websockets


class DeepgramStreamingClient:
    """Optional server-side Deepgram Nova-2 WebSocket streaming STT client."""

    DEEPGRAM_URL = (
        "wss://api.deepgram.com/v1/listen"
        "?model=nova-2&language=en&encoding=linear16&sample_rate=16000"
        "&channels=1&interim_results=true&endpointing=300"
    )

    def __init__(
        self,
        api_key: str,
        on_transcript: Callable[[str, bool], Awaitable[None]],
    ) -> None:
        self._api_key = api_key
        self._on_transcript = on_transcript
        self._ws = None
        self._recv_task: asyncio.Task | None = None

    async def connect(self) -> None:
        headers = {"Authorization": f"Token {self._api_key}"}
        self._ws = await websockets.connect(self.DEEPGRAM_URL, additional_headers=headers)
        self._recv_task = asyncio.create_task(self._receive_loop())

    async def send_audio(self, pcm_bytes: bytes) -> None:
        if self._ws is not None:
            await self._ws.send(pcm_bytes)

    async def _receive_loop(self) -> None:
        assert self._ws is not None
        try:
            async for raw in self._ws:
                data = json.loads(raw)
                if data.get("type") == "Results":
                    alts = data.get("channel", {}).get("alternatives", [])
                    if not alts:
                        continue
                    transcript = alts[0].get("transcript", "").strip()
                    is_final = bool(data.get("is_final", False))
                    if transcript:
                        await self._on_transcript(transcript, is_final)
        except asyncio.CancelledError:
            pass

    async def close(self) -> None:
        if self._recv_task:
            self._recv_task.cancel()
        if self._ws:
            await self._ws.close()
            self._ws = None
