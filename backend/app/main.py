import json
import logging
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.session.manager import SessionManager
from app.stt.deepgram_client import DeepgramStreamingClient

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("ai_speaking.main")

settings = get_settings()
app = FastAPI(title="AI Speaking Partner API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
async def public_config() -> dict[str, object]:
    """Expose non-secret runtime capabilities to the frontend."""
    return {
        "stt_mode": "deepgram" if settings.has_deepgram else "browser",
        "levels": ["A2", "B1", "B2"],
        "topics": [
            {"id": "free_talk", "label": "Free Talk"},
            {"id": "job_interview", "label": "Job Interview"},
            {"id": "ordering_food", "label": "Ordering Food"},
            {"id": "hotel_booking", "label": "Hotel Booking"},
            {"id": "ielts_speaking", "label": "IELTS Speaking (Part 1-2-3)"},
        ],
    }


@app.websocket("/ws/talk")
async def websocket_talk(websocket: WebSocket) -> None:
    await websocket.accept()
    session = SessionManager(websocket, settings)
    deepgram: DeepgramStreamingClient | None = None

    if settings.has_deepgram:
        async def on_dg_transcript(text: str, is_final: bool) -> None:
            await websocket.send_json(
                {"type": "stt_transcript", "text": text, "is_final": is_final}
            )
            if is_final:
                await session.cancel_active_response()
                session.start_response(text)

        try:
            deepgram = DeepgramStreamingClient(settings.deepgram_api_key, on_dg_transcript)
            await deepgram.connect()
        except Exception as exc:
            logger.warning("Deepgram connection failed, falling back to text input: %s", exc)
            deepgram = None

    try:
        await websocket.send_json({"type": "status", "status": "listening"})
        while True:
            message = await websocket.receive()
            if "text" in message:
                data = json.loads(message["text"])
                msg_type = data.get("type")

                if msg_type == "config":
                    session.level = data.get("level", "B1")
                    session.topic = data.get("topic", "free_talk")
                elif msg_type == "barge_in":
                    await session.cancel_active_response()
                elif msg_type == "user_text":
                    text = data.get("text", "").strip()
                    if text:
                        await session.cancel_active_response()
                        session.start_response(text)
            elif "bytes" in message and deepgram is not None:
                await deepgram.send_audio(message["bytes"])

    except WebSocketDisconnect:
        logger.info("Client disconnected.")
    finally:
        await session.cancel_active_response()
        if deepgram is not None:
            await deepgram.close()
