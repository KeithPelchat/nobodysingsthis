"use client";

import { useEffect, useRef, useState } from "react";

/** Big tap-friendly play button with a progress bar. Only one demo plays at a time. */
export default function DemoPlayer({ src, label, compact = false }: { src: string; label: string; compact?: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onTime = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    const onMeta = () => setDuration(a.duration || 0);
    const onEnd = () => setPlaying(false);
    const onPause = () => setPlaying(false);
    const onPlay = () => {
      setPlaying(true);
      document.querySelectorAll("audio").forEach((other) => {
        if (other !== a) other.pause();
      });
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("ended", onEnd);
    a.addEventListener("pause", onPause);
    a.addEventListener("play", onPlay);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("play", onPlay);
    };
  }, []);

  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = ref.current;
    if (!a || !a.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    a.currentTime = ((e.clientX - rect.left) / rect.width) * a.duration;
  };

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : label}
        className={`flex shrink-0 items-center justify-center rounded-full bg-pink text-white shadow-[0_3px_0_var(--pink-dark)] active:translate-y-0.5 ${
          compact ? "h-11 w-11 text-lg" : "h-14 w-14 text-2xl"
        }`}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <div className="min-w-0 flex-1">
        <div className="h-3 cursor-pointer rounded-full bg-line" onClick={seek} role="presentation">
          <div className="h-3 rounded-full bg-pink transition-[width]" style={{ width: `${progress * 100}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">
          {duration ? `${fmt(progress * duration)} / ${fmt(duration)}` : "Tap to play"}
        </p>
      </div>
      <audio ref={ref} src={src} preload="metadata" />
    </div>
  );
}
