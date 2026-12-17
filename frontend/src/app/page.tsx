"use client";

import { useState } from "react";
import { Mic, MicOff, Volume2, Loader2, AlertCircle } from "lucide-react";
import { useSpeakingSession, AgentStatus } from "@/hooks/useSpeakingSession";

const LEVELS = ["A2", "B1", "B2"] as const;
const TOPICS = [
  { id: "free_talk", label: "Free Talk" },
  { id: "job_interview", label: "Job Interview" },
  { id: "ordering_food", label: "Ordering Food" },
  { id: "hotel_booking", label: "Hotel Booking" },
  { id: "ielts_speaking", label: "IELTS Speaking" },
] as const;

const STATUS_BADGE: Record<AgentStatus, { label: string; cls: string }> = {
  idle: { label: "Ready", cls: "bg-zinc-800 text-zinc-300" },
  listening: { label: "Listening...", cls: "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40" },
  thinking: { label: "Thinking...", cls: "bg-amber-500/20 text-amber-300 border border-amber-500/40" },
  speaking: { label: "AI Speaking", cls: "bg-sky-500/20 text-sky-300 border border-sky-500/40" },
};

export default function HomePage() {
  const [level, setLevel] = useState<string>("B1");
  const [topic, setTopic] = useState<string>("free_talk");

  const { isMicOn, status, messages, interimText, error, latency, toggleMic } =
    useSpeakingSession(level, topic);

  const badge = STATUS_BADGE[status];

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            AI Speaking Partner
          </h1>
          <p className="text-xs text-zinc-400">
            Real-time English practice · Free Tier (Gemini + Edge TTS)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            aria-label="English level"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100 outline-none focus:border-sky-500"
          >
            {LEVELS.map((lv) => (
              <option key={lv} value={lv}>
                Level {lv}
              </option>
            ))}
          </select>

          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            aria-label="Conversation topic"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100 outline-none focus:border-sky-500"
          >
            {TOPICS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Status & Latency bar */}
      <div className="mt-4 flex items-center justify-between">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${badge.cls}`}>
          {status === "thinking" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {status === "speaking" && <Volume2 className="h-3.5 w-3.5" />}
          {badge.label}
        </span>

        {latency && (
          <span className="text-xs text-zinc-500">
            LLM: {latency.llm_first_token_ms}ms · TTS: {latency.tts_first_audio_ms}ms
          </span>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Transcript Area */}
      <section className="mt-4 flex-1 space-y-3 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        {messages.length === 0 && !interimText && (
          <div className="flex h-64 flex-col items-center justify-center text-center text-sm text-zinc-500">
            <p>Press the microphone button below and start speaking in English.</p>
            <p className="mt-1 text-xs text-zinc-600">
              You can interrupt (barge-in) anytime while the AI is speaking.
            </p>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                msg.role === "user"
                  ? "bg-sky-600 text-white"
                  : "bg-zinc-800 text-zinc-100"
              }`}
            >
              {msg.text}
            </div>
          </div>
        ))}

        {interimText && (
          <div className="flex justify-end">
            <div className="max-w-[80%] rounded-2xl border border-sky-500/40 bg-sky-950/40 px-4 py-2.5 text-sm italic text-sky-200">
              {interimText}
            </div>
          </div>
        )}
      </section>

      {/* Mic Control */}
      <footer className="mt-6 flex flex-col items-center gap-2 pb-2">
        <button
          type="button"
          onClick={toggleMic}
          className={`flex h-16 w-16 items-center justify-center rounded-full shadow-lg transition-all active:scale-95 ${
            isMicOn
              ? "bg-red-500 text-white hover:bg-red-600 ring-4 ring-red-500/30"
              : "bg-sky-500 text-white hover:bg-sky-600"
          }`}
          aria-label={isMicOn ? "Stop microphone" : "Start microphone"}
        >
          {isMicOn ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}
        </button>
        <span className="text-xs text-zinc-400">
          {isMicOn ? "Tap to stop" : "Tap to speak"}
        </span>
      </footer>
    </main>
  );
}
