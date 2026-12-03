"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { VideoView } from "@/lib/video/view";
import { planSlots, slotLabel, songBeats } from "@/lib/video/slots";

// Must match src/lib/video/config.ts (kept here so this client file stays small).
const ORIGINAL_MAX_BYTES = 20 * 1024 * 1024;
const MIN_SHORT_SIDE = 1000;
const LONG_SIDE = 2560;
const UPLOAD_MAX_BYTES = 4_000_000;

type Item = { key: string; name: string; state: "waiting" | "uploading" | "error"; error?: string; file: File };

export default function VideoFlow({ token, initial }: { token: string; initial: VideoView }) {
  const [view, setView] = useState<VideoView>(initial);
  const polling = view.status === "waiting_payment" || view.status === "analyzing" || view.status === "making";

  useEffect(() => {
    if (!polling) return;
    const t = setInterval(async () => {
      try {
        const r = await fetch(`/api/video/${token}/status`, { cache: "no-store" });
        if (r.ok) setView(await r.json());
      } catch {
        /* next tick */
      }
    }, view.status === "making" ? 10_000 : 4_000);
    return () => clearInterval(t);
  }, [polling, token, view.status]);

  switch (view.status) {
    case "waiting_payment":
      return (
        <Card>
          <h1 className="font-display text-3xl font-bold">Confirming your payment…</h1>
          <p className="mt-2 text-muted">This takes a few seconds. The photo upload opens here on its own.</p>
        </Card>
      );
    case "upload":
      return <Upload token={token} view={view} setView={setView} />;
    case "analyzing":
      return (
        <Card>
          <h1 className="font-display text-3xl font-bold">Matching your photos to the lyrics…</h1>
          <p className="mt-2 text-muted">This takes about a minute.</p>
        </Card>
      );
    case "storyboard":
      return <Storyboard token={token} view={view} setView={setView} />;
    case "making":
      return (
        <Card>
          <p className="text-sm font-semibold text-pink-dark">Storyboard approved ✅</p>
          <h1 className="font-display mt-1 text-3xl font-bold">Making your video for {view.recipientName}</h1>
          <p className="mt-2 text-muted">
            This takes about 15 minutes. You can close this page: we&apos;ll email you when it&apos;s ready, and it will
            appear here too.
          </p>
          <BackToSong view={view} />
        </Card>
      );
    case "review":
      return (
        <Card>
          <h1 className="font-display text-3xl font-bold">We&apos;re taking a quick look</h1>
          <p className="mt-2 text-muted">
            Before we make your video, a person on our team is checking something in the photos or the song. We&apos;ll
            email you, usually within a day. You don&apos;t need to do anything.
          </p>
          <BackToSong view={view} />
        </Card>
      );
    case "delivered":
      return <Delivered view={view} />;
    case "failed":
      return (
        <Card>
          <h1 className="font-display text-3xl font-bold">We hit a snag 😬</h1>
          <p className="mt-2 text-muted">
            Something went wrong while making your video. We&apos;ve been alerted and will email you with your video or a
            full refund.
          </p>
          <BackToSong view={view} />
        </Card>
      );
    case "refunded":
      return (
        <Card>
          <h1 className="font-display text-3xl font-bold">This video was refunded</h1>
          <BackToSong view={view} />
        </Card>
      );
    default:
      return (
        <Card>
          <h1 className="font-display text-3xl font-bold">This link has expired</h1>
          <p className="mt-2 text-muted">Videos last as long as the song&apos;s link (30 days).</p>
        </Card>
      );
  }
}

/** Shrink a photo in the browser: upright, at most 2560 px, JPEG under 4 MB. */
async function prepare(file: File): Promise<Blob> {
  if (file.size > ORIGINAL_MAX_BYTES) throw new Error("Too big (over 20 MB).");
  let bmp: ImageBitmap | HTMLImageElement;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    try {
      bmp = await new Promise<HTMLImageElement>((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = URL.createObjectURL(file);
      });
    } catch {
      throw new Error(
        /\.(heic|heif)$/i.test(file.name)
          ? "This browser can't open HEIC photos. Try again from your iPhone's Safari, or use JPG."
          : "We couldn't open this file. Try a JPG or PNG.",
      );
    }
  }
  const w = "naturalWidth" in bmp ? bmp.naturalWidth : bmp.width;
  const h = "naturalHeight" in bmp ? bmp.naturalHeight : bmp.height;
  if (Math.min(w, h) < MIN_SHORT_SIDE) throw new Error(`Too small (${w}×${h}). Use photos at least 1,000 px on the short side.`);
  const s = Math.min(1, LONG_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * s);
  canvas.height = Math.round(h * s);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't prepare this photo.");
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  for (const q of [0.88, 0.8, 0.7, 0.6]) {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= UPLOAD_MAX_BYTES) return blob;
  }
  throw new Error("This photo is too detailed to upload. Try another.");
}

function Upload({ token, view, setView }: { token: string; view: VideoView; setView: (v: VideoView) => void }) {
  const [rights, setRights] = useState(view.rightsOk);
  const [adOptIn, setAdOptIn] = useState(view.adOptIn);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const running = useRef(false);
  const count = view.photos.length;
  const room = view.max - count - items.filter((i) => i.state !== "error").length;

  function add(files: FileList | null) {
    if (!files) return;
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > list.length) setMsg(`We can use up to ${view.max} photos, so we added the first ${list.length}.`);
    setItems((cur) => [
      ...cur,
      ...list.map((file, i) => ({ key: `${Date.now()}-${i}-${file.name}`, name: file.name, state: "waiting" as const, file })),
    ]);
  }

  // Upload one at a time, so phones on slow connections don't stall.
  useEffect(() => {
    if (running.current) return;
    const next = items.find((i) => i.state === "waiting");
    if (!next) return;
    running.current = true;
    setItems((cur) => cur.map((i) => (i.key === next.key ? { ...i, state: "uploading" } : i)));
    (async () => {
      try {
        const blob = await prepare(next.file);
        const r = await fetch(`/api/video/${token}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || "Upload failed. Tap retry.");
        setView(data);
        setItems((cur) => cur.filter((i) => i.key !== next.key));
      } catch (e) {
        setItems((cur) => cur.map((i) => (i.key === next.key ? { ...i, state: "error", error: (e as Error).message } : i)));
      } finally {
        running.current = false;
        setItems((cur) => [...cur]); // wake the effect for the next file
      }
    })();
  }, [items, token, setView]);

  async function remove(id: string) {
    const r = await fetch(`/api/video/${token}/photos/${id}`, { method: "DELETE" });
    if (r.ok) setView(await r.json());
  }

  async function next() {
    setBusy(true);
    setMsg("");
    setView({ ...view, status: "analyzing" });
    try {
      const r = await fetch(`/api/video/${token}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rightsOk: true, adOptIn }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) setView(data);
      else {
        setView({ ...view, status: "upload" });
        setMsg(data.error || "Something went wrong. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const uploading = items.some((i) => i.state !== "error");
  return (
    <Card>
      <p className="text-sm font-semibold text-pink-dark">Step 1 of 2: your photos</p>
      <h1 className="font-display mt-1 text-3xl font-bold">Add photos of {view.recipientName}</h1>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
        <li>8 to 30 photos. 15 to 25 works best (about 6 to 9 seconds each).</li>
        <li>JPG, PNG, WebP or iPhone photos, up to 20 MB each, at least 1,000 px on the short side.</li>
        <li>Upright photos fill a phone screen best. Wide ones get a soft blurred background.</li>
        <li>Photos are deleted with your song and video, 30 days after your video is ready.</li>
      </ul>

      <label className="mt-4 flex items-start gap-3 rounded-2xl border border-line p-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={rights} onChange={(e) => setRights(e.target.checked)} />
        <span>
          These are my photos or I have permission to use them, and none are explicit, violent or hateful.{" "}
          <a href="/terms" className="underline" target="_blank">
            Terms
          </a>
        </span>
      </label>
      <label className="mt-2 flex items-start gap-3 rounded-2xl border border-line p-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={adOptIn} onChange={(e) => setAdOptIn(e.target.checked)} />
        <span>Optional: Nobody Sings This may share my finished video in its posts and ads.</span>
      </label>

      <label className={`btn-secondary mt-4 w-full ${!rights || room <= 0 ? "pointer-events-none opacity-50" : ""}`}>
        📷 {count ? "Add more photos" : "Choose photos"}
        <input
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          className="sr-only"
          disabled={!rights || room <= 0}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {!rights && <p className="mt-2 text-center text-xs text-muted">Tick the first box to choose photos.</p>}

      <p className="mt-4 font-semibold" aria-live="polite">
        {count} of {view.max} photos {count < view.min ? `(at least ${view.min})` : "✓"}
        {uploading ? " · uploading…" : ""}
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {view.photos.map((p) => (
          <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
            <button
              type="button"
              onClick={() => remove(p.id)}
              className="absolute top-1 right-1 h-8 w-8 rounded-full bg-ink/80 text-sm font-bold text-white"
              aria-label="Remove photo"
            >
              ✕
            </button>
          </div>
        ))}
        {items.map((i) => (
          <div key={i.key} className="flex aspect-square flex-col items-center justify-center rounded-xl border border-dashed border-line p-2 text-center text-xs">
            {i.state === "error" ? (
              <>
                <span className="font-semibold text-pink-dark">{i.error}</span>
                <span className="mt-1 flex gap-2">
                  <button type="button" className="underline" onClick={() => setItems((c) => c.map((x) => (x.key === i.key ? { ...x, state: "waiting", error: undefined } : x)))}>
                    Retry
                  </button>
                  <button type="button" className="underline" onClick={() => setItems((c) => c.filter((x) => x.key !== i.key))}>
                    Remove
                  </button>
                </span>
              </>
            ) : (
              <span className="text-muted">{i.state === "uploading" ? "Uploading…" : "Waiting…"}</span>
            )}
          </div>
        ))}
      </div>

      {msg && <p className="mt-3 text-sm font-semibold text-pink-dark">{msg}</p>}
      <button type="button" onClick={next} disabled={busy || uploading || count < view.min || !rights} className="btn-primary mt-5 w-full">
        Next: match photos to the lyrics
      </button>
      <BackToSong view={view} />
    </Card>
  );
}

function Storyboard({ token, view, setView }: { token: string; view: VideoView; setView: (v: VideoView) => void }) {
  const photos = useMemo(() => new Map(view.photos.map((p) => [p.id, p])), [view.photos]);
  const [order, setOrder] = useState(() => view.order.filter((id) => photos.has(id)));
  const [take, setTake] = useState(view.take);
  const [captions, setCaptions] = useState(view.captions);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const beats = useMemo(() => (view.lyrics ? songBeats(view.lyrics) : []), [view.lyrics]);
  const slots = useMemo(() => planSlots(beats, order.length), [beats, order.length]);

  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const o = [...order];
    [o[i], o[j]] = [o[j], o[i]];
    setOrder(o);
  }

  async function approve() {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch(`/api/video/${token}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order, take, captions }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) setView(data);
      else setMsg(data.error || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function edit() {
    setBusy(true);
    try {
      const r = await fetch(`/api/video/${token}/edit`, { method: "POST" });
      if (r.ok) setView(await r.json());
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <p className="text-sm font-semibold text-pink-dark">Step 2 of 2: your storyboard</p>
      <h1 className="font-display mt-1 text-3xl font-bold">Check which photo goes with which line</h1>
      <p className="mt-2 text-sm text-muted">
        We matched your photos to the lyrics. Use the arrows to swap photos, or ✕ to leave one out. Each photo plays
        while its lines are sung, with a slow zoom.
      </p>
      <ol className="mt-4 space-y-2">
        {order.map((id, i) => {
          const p = photos.get(id);
          const label = slots[i] ? slotLabel(beats, slots[i], view.breakLabel) : { lines: [], note: null };
          return (
            <li key={id} className="flex gap-3 rounded-2xl border border-line p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p?.url} alt="" className="h-24 w-20 flex-none rounded-lg object-cover" />
              <div className="min-w-0 flex-1 text-sm">
                {label.note && <p className="text-xs font-bold uppercase tracking-wide text-muted">{label.note}</p>}
                {label.lines.map((l, k) => (
                  <p key={k} className="leading-snug">
                    {l}
                  </p>
                ))}
                {p?.warn && <p className="mt-1 text-xs font-semibold text-pink-dark">⚠️ {p.warn}</p>}
              </div>
              <div className="flex flex-none flex-col gap-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="h-8 w-8 rounded-full border border-line disabled:opacity-30" aria-label="Move up">
                  ↑
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} className="h-8 w-8 rounded-full border border-line disabled:opacity-30" aria-label="Move down">
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => setOrder(order.filter((x) => x !== id))}
                  disabled={order.length <= view.min}
                  className="h-8 w-8 rounded-full border border-line disabled:opacity-30"
                  aria-label="Leave this photo out"
                >
                  ✕
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      {view.takes.length > 1 && (
        <fieldset className="mt-5">
          <legend className="font-semibold">Which take?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {view.takes.map((t) => (
              <label key={t.n} className={`rounded-full border-2 px-4 py-2 text-sm font-semibold ${take === t.n ? "border-ink bg-sun/40" : "border-line"}`}>
                <input type="radio" name="take" className="sr-only" checked={take === t.n} onChange={() => setTake(t.n)} />
                {t.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="mt-4 flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />
        Show the lyrics on screen
      </label>

      {msg && <p className="mt-3 text-sm font-semibold text-pink-dark">{msg}</p>}
      <button type="button" onClick={approve} disabled={busy} className="btn-primary mt-5 w-full">
        {busy ? "Starting…" : "🎬 Make my video"}
      </button>
      <button type="button" onClick={edit} disabled={busy} className="btn-secondary mt-2 w-full">
        Add or change photos
      </button>
      <p className="mt-3 text-center text-xs text-muted">Ready in about 15 minutes, in phone and TV sizes. Once it starts, the photos can&apos;t be changed.</p>
    </Card>
  );
}

function Delivered({ view }: { view: VideoView }) {
  const phone = view.outputs.find((o) => o.format === "9x16");
  return (
    <Card>
      <p className="text-sm font-semibold text-pink-dark">Your video is ready 🎉</p>
      <h1 className="font-display mt-1 text-3xl font-bold">{view.title || `A song for ${view.recipientName}`}</h1>
      {phone && (
        <video
          controls
          playsInline
          preload="metadata"
          poster={phone.posterUrl ?? undefined}
          src={phone.url}
          className="mx-auto mt-4 max-h-[70vh] w-auto rounded-2xl border-2 border-ink bg-ink"
        />
      )}
      <div className="mt-4 space-y-2">
        {view.outputs.map((o) => (
          <a key={o.format} href={o.downloadUrl} className="btn-secondary w-full" download>
            ⬇️ {o.format === "9x16" ? "Phone size (9:16)" : "TV size (16:9)"} · {o.mb} MB
          </a>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted">
        If you sent the song as a gift, the gift page now has a &quot;Watch the video&quot; button. Download the video to keep
        it: this page works until {view.expiresAt ? new Date(view.expiresAt).toLocaleDateString() : "the song's link expires"}.
      </p>
      <BackToSong view={view} />
    </Card>
  );
}

function BackToSong({ view }: { view: VideoView }) {
  return (
    <p className="mt-5 text-center text-sm">
      <a href={view.songUrl} className="font-semibold underline">
        Back to the song
      </a>
    </p>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">{children}</div>;
}
