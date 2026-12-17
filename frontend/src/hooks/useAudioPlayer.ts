"use client";

import { useCallback, useRef } from "react";

/**
 * Streams incoming MP3 audio chunks sequentially using Web Audio API
 * and supports instant cancellation (barge-in).
 */
export function useAudioPlayer() {
  const ctxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const getContext = useCallback(() => {
    if (!ctxRef.current) {
      ctxRef.current = new AudioContext();
    }
    if (ctxRef.current.state === "suspended") {
      void ctxRef.current.resume();
    }
    return ctxRef.current;
  }, []);

  const enqueueChunk = useCallback(
    async (arrayBuffer: ArrayBuffer) => {
      const ctx = getContext();
      try {
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        const startTime = Math.max(now, nextStartTimeRef.current);
        nextStartTimeRef.current = startTime + audioBuffer.duration;

        activeSourcesRef.current.add(source);
        source.onended = () => {
          activeSourcesRef.current.delete(source);
        };
        source.start(startTime);
      } catch {
        // Ignore partial/malformed chunk if cancelled mid-stream
      }
    },
    [getContext]
  );

  const stopAll = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    });
    activeSourcesRef.current.clear();
    if (ctxRef.current) {
      nextStartTimeRef.current = ctxRef.current.currentTime;
    }
  }, []);

  return { enqueueChunk, stopAll, getContext };
}
