"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioPlayer } from "./useAudioPlayer";

export type AgentStatus = "idle" | "listening" | "thinking" | "speaking";

export interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export interface LatencyMetrics {
  llm_first_token_ms: number;
  tts_first_audio_ms: number;
  total_ms: number;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getBackendWsUrl(): string {
  if (process.env.NEXT_PUBLIC_BACKEND_WS_URL) {
    return process.env.NEXT_PUBLIC_BACKEND_WS_URL;
  }
  if (
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1")
  ) {
    return "ws://localhost:8000/ws/talk";
  }
  return "wss://ai-speaking-ykni.onrender.com/ws/talk";
}

export function useSpeakingSession(level: string, topic: string) {
  const [isMicOn, setIsMicOn] = useState(false);
  const [status, setStatus] = useState<AgentStatus>("idle");
  const [messages, setMessages] = useState<Message[]>([]);
  const [interimText, setInterimText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<LatencyMetrics | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const isMicOnRef = useRef(false);
  const statusRef = useRef<AgentStatus>("idle");
  const streamingAiIdRef = useRef<string | null>(null);
  const pendingFinalRef = useRef<string>("");
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { enqueueChunk, stopAll, getContext } = useAudioPlayer();

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const sendBargeIn = useCallback(() => {
    stopAll();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "barge_in" }));
    }
  }, [stopAll]);

  const connectWebSocket = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(getBackendWsUrl());
    ws.binaryType = "arraybuffer";

    ws.onopen = () => {
      setError(null);
      ws.send(JSON.stringify({ type: "config", level, topic }));
    };

    ws.onmessage = async (event) => {
      if (event.data instanceof ArrayBuffer) {
        await enqueueChunk(event.data);
        return;
      }

      const data = JSON.parse(event.data as string);
      if (data.type === "status") {
        setStatus(data.status as AgentStatus);
        if (data.status === "speaking" || data.status === "thinking") {
          pendingFinalRef.current = "";
          setInterimText("");
        }
      } else if (data.type === "ai_text_delta") {
        let targetId = streamingAiIdRef.current;
        if (!targetId) {
          targetId = `ai-${Date.now()}`;
          streamingAiIdRef.current = targetId;
        }
        const delta = data.text as string;
        setMessages((prev) => {
          const exists = prev.some((m) => m.id === targetId);
          if (!exists) {
            return [...prev, { id: targetId!, role: "assistant", text: delta }];
          }
          return prev.map((m) =>
            m.id === targetId ? { ...m, text: m.text + delta } : m
          );
        });
      } else if (data.type === "ai_text_done") {
        streamingAiIdRef.current = null;
      } else if (data.type === "latency") {
        setLatency(data as LatencyMetrics);
      } else if (data.type === "error") {
        setError(data.message || "Unknown server error");
      }
    };

    ws.onerror = () => {
      setError("Cannot connect to backend server. Make sure FastAPI is running on port 8000.");
    };

    ws.onclose = () => {
      if (isMicOnRef.current) {
        setStatus("idle");
      }
    };

    wsRef.current = ws;
  }, [enqueueChunk, level, topic]);

  // Sync level/topic changes to active WebSocket
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "config", level, topic }));
    }
  }, [level, topic]);

  const startMic = useCallback(async () => {
    setError(null);
    getContext(); // Unlock AudioContext on user gesture

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      setError("Microphone permission denied. Please allow microphone access in your browser.");
      return;
    }

    connectWebSocket();

    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError("Your browser does not support Web Speech API. Please use Chrome or Edge.");
      return;
    }

    const recognition = new (SpeechRec as new () => SpeechRecognitionLike)();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      // Prevent echo loop on mobile speakers: ignore mic input while AI is thinking/speaking
      if (statusRef.current === "speaking" || statusRef.current === "thinking") {
        return;
      }

      let interim = "";
      let finalTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0].transcript;
        if (res.isFinal) {
          finalTranscript += text;
        } else {
          interim += text;
        }
      }

      setInterimText(interim);

      const cleanedFinal = finalTranscript.trim();
      if (cleanedFinal) {
        pendingFinalRef.current = pendingFinalRef.current
          ? `${pendingFinalRef.current} ${cleanedFinal}`
          : cleanedFinal;
      }

      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
      }

      // Wait 1.2s of silence after the last speech before sending to AI
      if (pendingFinalRef.current && !interim.trim()) {
        silenceTimerRef.current = setTimeout(() => {
          const toSend = pendingFinalRef.current.trim();
          pendingFinalRef.current = "";
          if (toSend && wsRef.current?.readyState === WebSocket.OPEN) {
            setInterimText("");
            streamingAiIdRef.current = null;
            setMessages((prev) => [
              ...prev,
              { id: `user-${Date.now()}`, role: "user", text: toSend },
            ]);
            wsRef.current.send(JSON.stringify({ type: "user_text", text: toSend }));
          }
        }, 1200);
      }
    };

    recognition.onerror = (e: { error: string }) => {
      if (e.error === "not-allowed") {
        setError("Microphone access was blocked.");
      }
    };

    recognition.onend = () => {
      if (isMicOnRef.current) {
        try {
          recognition.start();
        } catch {
          // Ignore restart race
        }
      }
    };

    recognitionRef.current = recognition;
    isMicOnRef.current = true;
    setIsMicOn(true);
    setStatus("listening");
    recognition.start();
  }, [connectWebSocket, getContext, sendBargeIn]);

  const stopMic = useCallback(() => {
    isMicOnRef.current = false;
    setIsMicOn(false);
    setStatus("idle");
    setInterimText("");
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    pendingFinalRef.current = "";
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    stopAll();
    wsRef.current?.close();
    wsRef.current = null;
  }, [stopAll]);

  const toggleMic = useCallback(() => {
    if (isMicOnRef.current) {
      stopMic();
    } else {
      void startMic();
    }
  }, [startMic, stopMic]);

  return {
    isMicOn,
    status,
    messages,
    interimText,
    error,
    latency,
    toggleMic,
  };
}
