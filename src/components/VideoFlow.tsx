"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { uploadPresigned } from "@vercel/blob/client";
import type { VideoView } from "@/lib/video/view";
import { planSlots, slotLabel, songBeats } from "@/lib/video/slots";

// Must match src/lib/video/config.ts (kept here so this client file stays small).
const ORIGINAL_MAX_BYTES = 20 * 1024 * 1024;
const MIN_SHORT_SIDE = 1000;
const LONG_SIDE = 2560;
const UPLOAD_MAX_BYTES = 4_000_000;

type Item = {
  key: string;
  name: string;
  kind: "photo" | "clip";
  state: "waiting" | "uploading" | "preparing" | "error";
  /** Clip upload progress, 0 to 100. */
  pct?: number;
  error?: string;
  file: File;
};

// Must match CLIP_TYPES in src/lib/video/config.ts.
const CLIP_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  "3gp": "video/3gpp",
};
const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|3gp)$/i.test(f.name);

/** The storage file type for a clip, from its name (or its type when the name has none we know). */
function clipExt(f: File): string {
  const m = /\.([a-z0-9]+)$/i.exec(f.name);
  const ext = m?.[1].toLowerCase();
  if (ext && CLIP_TYPES[ext]) return ext;
  const byType = Object.entries(CLIP_TYPES).find(([, t]) => t === f.type);
  return byType ? byType[0] : "mp4";
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Send one clip: the original goes straight to storage (it can be up to 200 MB), then the
 * server keeps its first 10 seconds without sound. Returns the updated page view.
 */
async function sendClip(token: string, clips: NonNullable<VideoView["clips"]>, file: File, onPct: (n: number) => void, onPreparing: () => void) {
  const ext = clipExt(file);
  const pathname = `${clips.prefix}${randomHex(8)}.${ext}`;
  if (clips.upload === "blob") {
    await uploadPresigned(pathname, file, {
      access: "private",
      handleUploadUrl: `/api/video/${token}/clips/upload`,
      contentType: CLIP_TYPES[ext],
      multipart: file.size > 25 * 1024 * 1024,
      onUploadProgress: (p) => onPct(Math.round(p.percentage)),
    });
  } else {
    const r = await fetch(`/api/video/${token}/clips/local?pathname=${encodeURIComponent(pathname)}`, { method: "PUT", body: file });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Upload failed. Tap retry.");
  }
  onPreparing();
  const r = await fetch(`/api/video/${token}/clips`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pathname }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "We couldn't use that video. Tap retry.");
  return data as VideoView;
}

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
  const clips = view.clips;
  const count = view.photos.length;
  const clipsHave = view.photos.filter((p) => p.clip).length;
  const room = view.max - count - items.filter((i) => i.state !== "error").length;

  function add(files: FileList | null) {
    if (!files) return;
    let clipRoom = clips ? clips.max - clipsHave - items.filter((i) => i.kind === "clip" && i.state !== "error").length : 0;
    const notes = new Set<string>();
    const list: Item[] = [];
    for (const [i, file] of Array.from(files).entries()) {
      if (list.length >= Math.max(0, room)) {
        notes.add(`We can use up to ${view.max} photos and videos, so we added the first ${list.length}.`);
        break;
      }
      const key = `${Date.now()}-${i}-${file.name}`;
      if (!isVideoFile(file)) {
        list.push({ key, name: file.name, kind: "photo", state: "waiting", file });
        continue;
      }
      if (!clips) {
        notes.add("Videos aren't available yet, so we skipped them. Please choose photos.");
        continue;
      }
      if (clipRoom <= 0) {
        notes.add(`We can use up to ${clips.max} videos, so we skipped the rest.`);
        continue;
      }
      if (file.size > clips.maxBytes) {
        list.push({ key, name: file.name, kind: "clip", state: "error", error: "Too big (over 200 MB). Try a shorter video.", file });
        continue;
      }
      clipRoom--;
      list.push({ key, name: file.name, kind: "clip", state: "waiting", file });
    }
    setMsg([...notes].join(" "));
    setItems((cur) => [...cur, ...list]);
  }

  // Upload one at a time, so phones on slow connections don't stall.
  useEffect(() => {
    if (running.current) return;
    const next = items.find((i) => i.state === "waiting");
    if (!next) return;
    running.current = true;
    const fail = (e: unknown) =>
      setItems((cur) => cur.map((i) => (i.key === next.key ? { ...i, state: "error", error: (e as Error).message || "Upload failed. Tap retry." } : i)));
    const done = (data: VideoView) => {
      setView(data);
      setItems((cur) => cur.filter((i) => i.key !== next.key));
    };
    let released = false;
    const release = () => {
      if (released) return; // only once: by then the next file may own the lock
      released = true;
      running.current = false;
      setItems((cur) => [...cur]); // wake the effect for the next file
    };
    (async () => {
      setItems((cur) => cur.map((i) => (i.key === next.key ? { ...i, state: "uploading" } : i)));
      if (next.kind === "clip" && clips) {
        // The server takes up to a minute to prepare a clip, so the next file starts uploading meanwhile.
        try {
          done(
            await sendClip(
              token,
              clips,
              next.file,
              (pct) => setItems((cur) => cur.map((i) => (i.key === next.key ? { ...i, pct } : i))),
              () => {
                setItems((cur) => cur.map((i) => (i.key === next.key ? { ...i, state: "preparing" } : i)));
                release();
              },
            ),
          );
        } catch (e) {
          fail(e);
        } finally {
          release();
        }
        return;
      }
      try {
        const blob = await prepare(next.file);
        const r = await fetch(`/api/video/${token}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || "Upload failed. Tap retry.");
        done(data);
      } catch (e) {
        fail(e);
      } finally {
        release();
      }
    })();
  }, [items, token, setView, clips]);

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
      <p className="text-sm font-semibold text-pink-dark">Step 1 of 2: your {clips ? "photos and videos" : "photos"}</p>
      <h1 className="font-display mt-1 text-3xl font-bold">Add {clips ? "photos and videos" : "photos"} of {view.recipientName}</h1>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
        {clips ? (
          <li>8 to 30 in total, including up to {clips.max} short videos. 15 to 25 works best (about 6 to 9 seconds each).</li>
        ) : (
          <li>8 to 30 photos. 15 to 25 works best (about 6 to 9 seconds each).</li>
        )}
        <li>JPG, PNG, WebP or iPhone photos, up to 20 MB each, at least 1,000 px on the short side.</li>
        {clips && (
          <li>
            Videos from your phone or computer, up to 200 MB each. We use the first {clips.maxSeconds} seconds, without their
            sound (your song plays over them).
          </li>
        )}
        <li>Upright {clips ? "photos and videos" : "photos"} fill a phone screen best. Wide ones get a soft blurred background.</li>
        <li>{clips ? "Photos and videos are" : "Photos are"} deleted with your song and video, 30 days after your video is ready.</li>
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
        📷 {count ? (clips ? "Add more photos or videos" : "Add more photos") : clips ? "Choose photos and videos" : "Choose photos"}
        <input
          type="file"
          accept={clips ? "image/*,.heic,.heif,video/*,.mov,.mp4,.m4v,.webm,.3gp" : "image/*,.heic,.heif"}
          multiple
          className="sr-only"
          disabled={!rights || room <= 0}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {!rights && <p className="mt-2 text-center text-xs text-muted">Tick the first box to choose {clips ? "photos and videos" : "photos"}.</p>}

      <p className="mt-4 font-semibold" aria-live="polite">
        {count} of {view.max} {clips ? "photos and videos" : "photos"} {count < view.min ? `(at least ${view.min})` : "✓"}
        {clips && clipsHave ? ` · ${clipsHave} of ${clips.max} videos` : ""}
        {uploading ? " · uploading…" : ""}
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {view.photos.map((p) => (
          <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
            {p.clip && <ClipBadge seconds={p.seconds} />}
            <button
              type="button"
              onClick={() => remove(p.id)}
              className="absolute top-1 right-1 h-8 w-8 rounded-full bg-ink/80 text-sm font-bold text-white"
              aria-label={p.clip ? "Remove video" : "Remove photo"}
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
              <span className="text-muted">
                {i.kind === "clip" ? "🎬 " : ""}
                {i.state === "preparing"
                  ? "Preparing video… (up to a minute)"
                  : i.state === "uploading"
                    ? i.kind === "clip" && i.pct != null
                      ? `Uploading ${i.pct}%`
                      : "Uploading…"
                    : "Waiting…"}
              </span>
            )}
          </div>
        ))}
      </div>

      {msg && <p className="mt-3 text-sm font-semibold text-pink-dark">{msg}</p>}
      <button type="button" onClick={next} disabled={busy || uploading || count < view.min || !rights} className="btn-primary mt-5 w-full">
        Next: match {clips ? "photos and videos" : "photos"} to the lyrics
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
        {order.some((id) => photos.get(id)?.clip) &&
          " Videos play from their start without sound; if a video is shorter than its lines, its last moment holds on screen."}
      </p>
      <ol className="mt-4 space-y-2">
        {order.map((id, i) => {
          const p = photos.get(id);
          const label = slots[i] ? slotLabel(beats, slots[i], view.breakLabel) : { lines: [], note: null };
          return (
            <li key={id} className="flex gap-3 rounded-2xl border border-line p-2">
              <div className="relative h-24 w-20 flex-none overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p?.url} alt="" className="h-full w-full object-cover" />
                {p?.clip && <ClipBadge seconds={p.seconds} />}
              </div>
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
        {view.clips ? "Add or change photos and videos" : "Add or change photos"}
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

function ClipBadge({ seconds }: { seconds: number | null }) {
  return (
    <span className="absolute bottom-1 left-1 rounded-full bg-ink/80 px-2 py-0.5 text-xs font-bold text-white">
      ▶ {seconds != null ? `0:${String(Math.round(seconds)).padStart(2, "0")}` : "video"}
    </span>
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
