"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { GiftView } from "@/lib/songView";
import LyricsSheet from "./LyricsSheet";
import { GIFT_FILM_LINE } from "@/lib/reactions/copy";

// Recipient-side: a wrapped present, then the note, the song, the lyrics and a download.
export default function GiftReveal({ giftToken, view }: { giftToken: string; view: GiftView }) {
  const [open, setOpen] = useState(false);
  const [watching, setWatching] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  if (view.status !== "ready") {
    return (
      <Card>
        <p className="text-5xl" aria-hidden>
          🎁
        </p>
        <h1 className="font-display mt-3 text-3xl font-bold">
          {view.status === "expired" ? "This gift link has expired" : "This gift isn't available"}
        </h1>
        <p className="mt-2 text-muted">
          {view.status === "expired"
            ? "Song links last 30 days. Ask the person who sent it for the MP3."
            : "Ask the person who sent it to send you a fresh link."}
        </p>
      </Card>
    );
  }

  function unwrap() {
    setOpen(true);
    fetch(`/api/gift/${giftToken}/opened`, { method: "POST" }).catch(() => {});
  }

  if (!open) {
    return (
      <Card>
        <p className="text-sm font-semibold text-pink-dark">Hey {view.recipientName}!</p>
        <h1 className="font-display mt-1 text-3xl font-bold">
          {view.from ? `${view.from} sent you a song` : "Someone sent you a song"}
        </h1>
        <button
          type="button"
          onClick={unwrap}
          className="group mx-auto mt-14 block focus:outline-none"
          aria-label="Unwrap your gift"
        >
          <span className="block text-[6rem] leading-none transition-transform group-hover:scale-110 motion-safe:animate-bounce">
            🎁
          </span>
          <span className="btn-primary mt-6">Tap to unwrap</span>
        </button>
        <p className="mt-6 text-xs text-muted">Turn your sound on 🔊</p>
        {view.share && <p className="mt-2 text-xs text-muted">{GIFT_FILM_LINE}</p>}
      </Card>
    );
  }

  return (
    <Card>
      <p className="text-sm font-semibold text-pink-dark">🎉 A custom song for {view.recipientName}</p>
      <h1 className="font-display mt-1 text-3xl font-bold">{view.title || `A song for ${view.recipientName}`}</h1>
      {(view.note || view.from) && (
        <div className="mt-4 rounded-2xl bg-sun/30 p-4 text-left">
          {view.note && <p className="text-lg whitespace-pre-line">{view.note}</p>}
          {view.from && <p className={`font-semibold ${view.note ? "mt-2" : ""}`}>From {view.from} 💛</p>}
        </div>
      )}
      {view.video && (
        <div className="mt-5 rounded-2xl border border-line bg-ink p-3">
          {watching ? (
            <>
              <video
                controls
                autoPlay
                playsInline
                preload="auto"
                poster={view.video.poster ?? undefined}
                src={view.video.url}
                onPlay={() => audioRef.current?.pause()}
                className="mx-auto max-h-[70vh] w-auto rounded-xl"
              />
              <a href={view.video.download} className="btn-secondary mt-3 w-full" download>
                ⬇️ Save the video
              </a>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                audioRef.current?.pause();
                setWatching(true);
              }}
              className="btn-primary w-full"
            >
              🎬 Watch the video
            </button>
          )}
        </div>
      )}
      <div className="mt-5 rounded-2xl border border-line bg-cream/50 p-3">
        <audio ref={audioRef} controls autoPlay={!watching} preload="auto" src={`/api/gift/${giftToken}/audio`} className="w-full" />
        <a href={`/api/gift/${giftToken}/audio?download=1`} className="btn-secondary mt-3 w-full" download>
          ⬇️ Save the MP3
        </a>
      </div>
      {view.lyrics && (
        <details className="mt-6 text-left" open>
          <summary className="cursor-pointer font-bold">Lyrics</summary>
          <div className="mt-3">
            <LyricsSheet lyrics={view.lyrics} breakLabel={view.breakLabel} />
          </div>
        </details>
      )}
      <p className="mt-6 text-xs text-muted">
        Written and sung by AI. Save the MP3 to keep it: this link works until{" "}
        {view.expiresAt ? new Date(view.expiresAt).toLocaleDateString() : "30 days after the song was made"}.
      </p>
      {view.share && (
        <div className="mt-6 rounded-2xl bg-sun/30 p-4">
          <p className="font-semibold">{view.from ? `Send ${view.from} a thank-you 💌` : "Say thanks 💌"}</p>
          <p className="mt-1 text-sm">Did someone film you? You can share that too.</p>
          <a href={view.share.url} className="btn-secondary mt-3 w-full">
            {view.from ? `Thank ${view.from} or share a video` : "Say thanks or share a video"}
          </a>
        </div>
      )}
      <div className="mt-6 border-t border-line pt-5">
        <p className="font-semibold">Want to make one for someone?</p>
        <Link href="/?utm_source=gift&utm_medium=recipient" className="btn-secondary mt-2">
          🎵 Make a funny song
        </Link>
      </div>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 text-center shadow-[0_6px_0_var(--ink)]">
      {children}
    </div>
  );
}
