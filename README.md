# AI Speaking Partner (MVP - Phase 1)

Real-time English speaking practice web app for Vietnamese learners (CEFR A2–B2), built with a **100% free** streaming pipeline:
- **Frontend:** Next.js + React + Tailwind CSS (Web Speech API STT + Web Audio API streaming player + Barge-in)
- **Backend:** Python FastAPI + WebSocket (`/ws/talk`)
- **LLM:** Google Gemini (`gemini-2.5-flash` streaming, Free Tier)
- **TTS:** `edge-tts` (Microsoft Edge Neural Voices streaming, 100% free, no API key)
- **STT (Optional):** Deepgram Nova-2 streaming if `DEEPGRAM_API_KEY` is provided, otherwise Browser Web Speech API (Chrome/Edge).

## 1. Environment Variables

Copy `.env.example` to `.env` at the project root:

```bash
cp .env.example .env
```

Fill in your free Gemini API key from [aistudio.google.com](https://aistudio.google.com):

```env
GEMINI_API_KEY=your_actual_gemini_api_key
DEEPGRAM_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
TTS_VOICE=en-US-AriaNeural
CORS_ORIGINS=http://localhost:3000
```

## 2. Run Backend (FastAPI)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## 3. Run Frontend (Next.js)

```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in **Chrome** or **Edge**, allow microphone access, and start speaking!
