"use client";

import { useEffect, useRef, useState } from "react";
import type { SongView } from "@/lib/songView";
import LyricsSheet from "./LyricsSheet";
import GiftBox from "./GiftBox";
import { ASK_HEADLINE, ASK_REWARD, FILM_TIPS, REWARD_PROMISE } from "@/lib/reactions/copy";

const STAGES = [
  "Payment confirmed 🎉",
  "Tuning the instruments…",
  "The singer is warming up…",
  "Recording your verse…",
  "Laying down that chorus…",
  "Mixing and mastering…",
  "Almost there…",
];

export default function SongStatus({ token, initial }: { token: string; initial: SongView }) {
  const [view, setView] = useState<SongView>(initial);
  const [elapsed, setElapsed] = useState(0);
  const [rerollMsg, setRerollMsg] = useState("");
  const [rerollBusy, setRerollBusy] = useState(false);
  const started = useRef(0);

  const active = view.status === "waiting_payment" || view.status === "generating" || view.rerolling;

  // Poll while something is in progress; switch to the player without a reload.
  useEffect(() => {
    if (!active) return;
    if (!started.current) started.current = Date.now();
    const tick = setInterval(() => setElapsed(Math.floor((Date.now() - started.current) / 1000)), 1000);
    const poll = setInterval(async () => {
      try {
        const r = await fetch(`/api/song/${token}/status`, { cache: "no-store" });
        if (r.ok) setView(await r.json());
      } catch {
        /* try again next tick */
      }
    }, 4000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [active, token]);

  async function reroll() {
    setRerollBusy(true);
    setRerollMsg("");
    try {
      const r = await fetch(`/api/song/${token}/reroll`, { method: "POST" });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRerollMsg(data.error || "Couldn't start the re-roll.");
        setView((v) => ({ ...v, canReroll: false }));
      } else {
        setView((v) => ({ ...v, canReroll: false, rerolling: true }));
        started.current = Date.now();
      }
    } finally {
      setRerollBusy(false);
    }
  }

  if (view.status === "expired") {
    return (
      <Card>
        <h1 className="font-display text-3xl font-bold">This link has expired</h1>
        <p className="mt-2 text-muted">Song links last 30 days. If you need your song again, reply to your delivery email.</p>
      </Card>
    );
  }

  if (view.status === "draft") {
    return (
      <Card>
        <h1 className="font-display text-3xl font-bold">This song isn&apos;t paid for yet</h1>
        <a className="btn-primary mt-4" href={`/create?draft=${token}`}>
          Back to my lyrics
        </a>
      </Card>
    );
  }

  if (view.status === "refunded") {
    return (
      <Card>
        <h1 className="font-display text-3xl font-bold">This order was refunded</h1>
        <p className="mt-2 text-muted">Thanks for giving us a try. We hope to make you a song another time.</p>
      </Card>
    );
  }

  if (view.status === "failed") {
    return (
      <Card>
        <h1 className="font-display text-3xl font-bold">We hit a snag 😬</h1>
        <p className="mt-2 text-muted">
          Something went wrong while making your song for {view.recipientName}. We&apos;ve been alerted and will
          email you shortly with your song or a full refund. You don&apos;t need to do anything.
        </p>
      </Card>
    );
  }

  if (view.status === "waiting_payment" || view.status === "generating") {
    const stage =
      view.status === "waiting_payment"
        ? "Confirming your payment…"
        : STAGES[Math.min(STAGES.length - 1, Math.floor(elapsed / 12))];
    const pct = view.status === "waiting_payment" ? 5 : Math.min(95, 8 + elapsed * 0.9);
    return (
      <Card>
        <p className="text-sm font-semibold text-pink-dark">Step 3 of 3</p>
        <h1 className="font-display mt-1 text-3xl font-bold">Making your song for {view.recipientName}</h1>
        <p className="mt-2 text-muted">This usually takes 2 to 4 minutes. You can stay here; the song will appear on its own. We&apos;ll also email you the link.</p>
        <div className="mt-6" role="status" aria-live="polite">
          <div className="h-4 overflow-hidden rounded-full bg-line">
            <div className="h-4 rounded-full bg-pink transition-[width] duration-1000" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-3 font-semibold">{stage}</p>
        </div>
        <PackNote view={view} />
        {view.lyrics && <LyricsBlock view={view} />}
      </Card>
    );
  }

  // delivered
  return (
    <Card>
      <p className="text-sm font-semibold text-pink-dark">Your song is ready 🎉</p>
      <h1 className="font-display mt-1 text-3xl font-bold">{view.title || `A song for ${view.recipientName}`}</h1>
      <div className="mt-5 space-y-4">
        {view.takes.map((t) => (
          <div key={t.n} className="rounded-2xl border border-line bg-cream/50 p-3">
            <p className="mb-2 font-semibold">{t.label}</p>
            <audio controls preload="metadata" src={`/api/song/${token}/audio/${t.n}`} />
            <a href={`/api/song/${token}/audio/${t.n}?download=1`} className="btn-secondary mt-3 w-full" download>
              ⬇️ Download MP3
            </a>
          </div>
        ))}
      </div>

      {view.rerolling && (
        <div className="mt-5 rounded-2xl bg-sun/30 p-4" role="status" aria-live="polite">
          <p className="font-semibold">Making your re-roll… it will appear here in a few minutes.</p>
        </div>
      )}

      {view.canReroll && (
        <div className="mt-6 rounded-2xl border-2 border-dashed border-line p-4 text-center">
          <p className="font-semibold">Want a different performance?</p>
          <p className="text-sm text-muted">One free re-roll: same lyrics, brand-new take. Your current song stays here too.</p>
          <button type="button" onClick={reroll} disabled={rerollBusy} className="btn-secondary mt-3">
            {rerollBusy ? "Starting…" : "🔁 Use my free re-roll"}
          </button>
        </div>
      )}
      {rerollMsg && <p className="mt-3 text-sm font-semibold text-pink-dark">{rerollMsg}</p>}

      <GiftBox token={token} view={view} onChange={setView} />

      <ShareBox view={view} />

      <VideoBox token={token} view={view} />

      <PackNote view={view} />

      <LyricsBlock view={view} />
      <p className="mt-6 text-xs text-muted">
        Written and sung by AI. Download your MP3: this page works until{" "}
        {view.expiresAt ? new Date(view.expiresAt).toLocaleDateString() : "30 days after delivery"}.
      </p>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">{children}</div>;
}

/** "You have N songs left in your pack": the way back to make the next one. */
function PackNote({ view }: { view: SongView }) {
  if (!view.pack || view.pack.left <= 0) return null;
  const { left, total, url } = view.pack;
  return (
    <div className="mt-6 rounded-2xl bg-ink p-4 text-cream">
      <p className="font-semibold">
        🎟️ You have {left} of {total} songs left in your pack
      </p>
      <p className="mt-1 text-sm opacity-90">Make the next one now or any time. They don&apos;t expire, and we emailed you the link.</p>
      <a href={url} className="btn-primary mt-3 w-full">
        🎵 Make your next song
      </a>
    </div>
  );
}

function LyricsBlock({ view }: { view: SongView }) {
  if (!view.lyrics) return null;
  return (
    <details className="mt-6" open={view.status === "delivered"}>
      <summary className="cursor-pointer font-bold">Lyrics</summary>
      <div className="mt-3">
        <LyricsSheet lyrics={view.lyrics} breakLabel={view.breakLabel} />
      </div>
    </details>
  );
}

const VIDEO_STATUS: Record<string, string> = {
  paid: "Waiting for your photos",
  analyzing: "Checking your photos",
  storyboard: "Waiting for you to approve the storyboard",
  queued: "Being made now",
  rendering: "Being made now",
  held: "Getting a quick check from our team",
  delivered: "Ready to watch 🎉",
  failed: "We hit a snag. We've been alerted",
  refunded: "Refunded",
};

/** The photo video add-on: an offer on a delivered song, or the way back to the video page. */
function VideoBox({ token, view }: { token: string; view: SongView }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const v = view.video;
  if (!v) return null;
  if (!v.offer && v.url) {
    return (
      <div className="mt-6 rounded-2xl border-2 border-ink bg-sun/30 p-4">
        <p className="font-semibold">🎬 {v.clips ? "Your video" : "Your photo video"}</p>
        <p className="text-sm text-muted">{VIDEO_STATUS[v.status ?? ""] ?? "In progress"}</p>
        <a href={v.url} className="btn-primary mt-3 w-full">
          {v.status === "delivered" ? "Watch my video" : v.status === "paid" ? (v.clips ? "Add my photos and videos" : "Add my photos") : "Open my video page"}
        </a>
      </div>
    );
  }
  async function buy() {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch(`/api/song/${token}/video/checkout`, { method: "POST" });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.url) window.location.href = data.url;
      else setMsg(data.error || "Couldn't open checkout. Please try again.");
    } catch {
      setMsg("Couldn't open checkout. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-6 rounded-2xl border-2 border-ink bg-sun/30 p-4">
      <p className="font-display text-xl font-bold">🎬 {v.clips ? "Turn it into a video" : "Turn it into a photo video"}</p>
      {v.clips ? (
        <p className="mt-1 text-sm">
          Add 8 to 30 photos and short videos of {view.recipientName} (up to 5 videos). We set them to the whole song
          with the lyrics on screen, in phone and TV sizes. You approve which photo or video goes with which line first.
        </p>
      ) : (
        <p className="mt-1 text-sm">
          Add 8 to 30 photos of {view.recipientName}. We set them to the whole song with the lyrics on screen, in phone
          and TV sizes. You approve which photo goes with which line first.
        </p>
      )}
      <button type="button" onClick={buy} disabled={busy} className="btn-primary mt-3 w-full">
        {busy ? "Opening checkout…" : `${v.clips ? "Make my video" : "Make a photo video"} (${v.price})`}
      </button>
      {msg && <p className="mt-2 text-sm font-semibold text-pink-dark">{msg}</p>}
    </div>
  );
}

/** Reactions and reviews: the "film the reveal" ask, and the way to share one afterwards. */
function ShareBox({ view }: { view: SongView }) {
  if (!view.share) return null;
  return (
    <div className="mt-6 rounded-2xl border-2 border-dashed border-ink/40 p-4">
      <p className="font-display text-xl font-bold">🎥 {ASK_HEADLINE}</p>
      <p className="mt-1">{ASK_REWARD}</p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer font-semibold text-pink-dark">Filming tips</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {FILM_TIPS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
      <a href={view.share.url} className="btn-primary mt-3 w-full">
        Share a reaction or review
      </a>
      <p className="mt-2 text-xs text-muted">{REWARD_PROMISE}</p>
    </div>
  );
}
