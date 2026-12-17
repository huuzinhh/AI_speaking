from typing import AsyncGenerator
import edge_tts


class EdgeTTSClient:
    """Free streaming Text-to-Speech using Microsoft Edge Neural voices."""

    def __init__(self, voice: str = "en-US-AriaNeural") -> None:
        self.voice = voice

    async def synthesize_sentence(self, text: str) -> bytes:
        """Synthesize a complete sentence into a single MP3 buffer for smooth playback."""
        clean_text = text.strip()
        if not clean_text:
            return b""
        communicate = edge_tts.Communicate(clean_text, self.voice)
        chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                chunks.append(chunk["data"])
        return b"".join(chunks)
