"use client";

import { useState } from "react";
import { uploadPresigned } from "@vercel/blob/client";
import type { ShareView } from "@/lib/reactions/view";
import {
  BOX_ADS,
  BOX_MARKETING_REVIEW,
  BOX_MARKETING_VIDEO,
  BOX_PEOPLE,
  BOX_RIGHTS,
  FILM_TIPS,
  REWARD_PROMISE,
} from "@/lib/reactions/copy";

// Must match REACTION_TYPES in src/lib/reactions/config.ts.
const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

function fileExt(f: File): string {
  const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1].toLowerCase();
  if (ext && TYPES[ext]) return ext;
  return Object.entries(TYPES).find(([, t]) => t === f.type)?.[0] ?? "mp4";
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The video's length from the browser, or null if it can't tell (we check again on the server). */
function videoSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (n: number | null) => {
      URL.revokeObjectURL(url);
      resolve(n);
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

type Tab = "video" | "review" | "thanks";

export default function ShareFlow({ token, view, backHref }: { token: string; view: ShareView; backHref: string }) {
  const [adult, setAdult] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("video");

  if (view.status !== "open") {
    return (
      <Card>
        <h1 className="font-display text-3xl font-bold">This link isn&apos;t open right now</h1>
        <p className="mt-2 text-muted">Sharing opens once the song is ready, and closes when its link expires after 30 days.</p>
      </Card>
    );
  }
  const recipient = view.source === "recipient";

  if (recipient && adult !== true) {
    return (
      <Card>
        <p className="text-sm font-semibold text-pink-dark">Hey {view.recipientName}!</p>
        <h1 className="font-display mt-1 text-3xl font-bold">Before you share</h1>
        {adult === false ? (
          <>
            <p className="mt-3 text-lg font-semibold">Ask a parent to share it.</p>
            <p className="mt-1 text-muted">Thanks for wanting to! A parent or guardian can send it from their own phone.</p>
            <a href={backHref} className="btn-secondary mt-5 w-full">
              Back to the song
            </a>
          </>
        ) : (
          <>
            <p className="mt-3 text-lg">Are you 18 or older?</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" className="btn-primary" onClick={() => setAdult(true)}>
                Yes
              </button>
              <button type="button" className="btn-secondary" onClick={() => setAdult(false)}>
                No
              </button>
            </div>
          </>
        )}
      </Card>
    );
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "video", label: "🎥 Reaction video" },
    { id: "review", label: "⭐ Review" },
    ...(recipient ? [{ id: "thanks" as Tab, label: `💌 Thank ${view.from || "them"}` }] : []),
  ];

  return (
    <Card>
      <p className="text-sm font-semibold text-pink-dark">{recipient ? `A song for ${view.recipientName}` : `Your song for ${view.recipientName}`}</p>
      <h1 className="font-display mt-1 text-3xl font-bold">{recipient ? "Share how it went" : "Share the reaction"}</h1>

      {view.code ? (
        <RewardCode code={view.code} />
      ) : view.rewardTaken ? (
        <p className="mt-2 text-sm text-muted">This song&apos;s free-song code has already been claimed. We&apos;d still love to see it!</p>
      ) : (
        <p className="mt-2">
          Share a reaction video and your next song is free.{" "}
          <span className="text-sm text-muted">{REWARD_PROMISE}</span>
        </p>
      )}

      <div role="tablist" className="mt-5 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-2xl border-2 px-4 py-2 font-semibold ${tab === t.id ? "border-pink bg-pink/10" : "border-line bg-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {tab === "video" && <VideoForm token={token} view={view} adult={recipient ? adult : undefined} />}
        {tab === "review" && <TextForm token={token} view={view} kind="review" adult={recipient ? adult : undefined} />}
        {tab === "thanks" && <TextForm token={token} view={view} kind="thank_you" adult={adult} />}
      </div>

      <a href={backHref} className="mt-6 block text-center text-sm font-semibold text-pink-dark underline underline-offset-4">
        Back to the song
      </a>
    </Card>
  );
}

type OpenView = Extract<ShareView, { status: "open" }>;

function Card({ children }: { children: React.ReactNode }) {
  return <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">{children}</div>;
}

function RewardCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 rounded-2xl bg-ink p-4 text-cream" role="status">
      <p className="font-semibold">🎁 Your free-song code</p>
      <p className="font-display mt-1 text-3xl font-bold tracking-wide">{code}</p>
      <p className="mt-1 text-sm opacity-90">Enter it at checkout for your next song. One use, good for 60 days.</p>
      <button
        type="button"
        className="btn-secondary mt-3"
        onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true))}
      >
        {copied ? "Copied ✓" : "Copy code"}
      </button>
    </div>
  );
}

function Field(props: { id: string; label: string; value: string; onChange: (v: string) => void; max: number; placeholder?: string; hint?: string; multiline?: boolean }) {
  const cls = "mt-1 w-full rounded-xl border-2 border-line bg-white px-3 py-3 text-base";
  return (
    <div>
      <label htmlFor={props.id} className="font-bold">
        {props.label}
      </label>
      {props.hint && <p className="text-sm text-muted">{props.hint}</p>}
      {props.multiline ? (
        <textarea id={props.id} rows={4} className={cls} value={props.value} maxLength={props.max} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input id={props.id} className={cls} value={props.value} maxLength={props.max} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      )}
    </div>
  );
}

function Box({ checked, onChange, children }: { checked: boolean; onChange: (b: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function Stars({ value, onChange, optional }: { value: number; onChange: (n: number) => void; optional?: boolean }) {
  return (
    <fieldset>
      <legend className="font-bold">How did it go?{optional ? <span className="font-normal text-muted"> (optional)</span> : null}</legend>
      <div className="mt-1 flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            aria-pressed={value === n}
            onClick={() => onChange(value === n && optional ? 0 : n)}
            className={`text-3xl leading-none ${n <= value ? "" : "opacity-30 grayscale"}`}
          >
            ⭐
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const termsLink = (
  <a href="/terms#reactions" className="underline" target="_blank">
    Terms
  </a>
);

function VideoForm({ token, view, adult }: { token: string; view: OpenView; adult?: boolean | null }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [context, setContext] = useState("");
  const [signName, setSignName] = useState("");
  const [rights, setRights] = useState(false);
  const [site, setSite] = useState(false);
  const [ads, setAds] = useState(false);
  const [people, setPeople] = useState(false);
  const [phase, setPhase] = useState<"form" | "uploading" | "checking" | "done">("form");
  const [pct, setPct] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ code: string | null; note: string | null; held: boolean; consentUrl: string | null } | null>(null);

  async function pick(f: File | null) {
    setError("");
    setFile(null);
    if (!f) return;
    if (f.size > view.limits.maxBytes) return setError("That video is over 200 MB. Try a shorter one, or film in 1080p instead of 4K.");
    const s = await videoSeconds(f);
    if (s != null && s > view.limits.maxSeconds + 1) return setError("That video is longer than 5 minutes. Trim it and try again.");
    if (s != null && s < view.limits.minSeconds) setError(`Heads up: videos under ${view.limits.minSeconds} seconds don't get a free-song code.`);
    setFile(f);
  }

  async function submit() {
    setError("");
    if (!file) return setError("Pick your video first.");
    if (!name.trim()) return setError("Add the name to show with it, like Sarah K.");
    if (!rights || !people) return setError("Tick the two required boxes to share.");
    try {
      setPhase("uploading");
      setPct(0);
      const startRes = await fetch(`/api/share/${view.via}/${token}/video`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: name,
          rating: rating || undefined,
          body,
          context,
          rightsOk: rights,
          peopleOk: people,
          siteOk: site,
          adsOk: site && ads,
          signName,
          adult: adult ?? undefined,
        }),
      });
      const start = await startRes.json().catch(() => ({}));
      if (!startRes.ok) throw new Error(start.error || "Couldn't start the upload.");
      const ext = fileExt(file);
      const pathname = `${start.prefix}${randomHex(8)}.${ext}`;
      if (start.upload === "blob") {
        await uploadPresigned(pathname, file, {
          access: "private",
          handleUploadUrl: `/api/share/${view.via}/${token}/video/upload`,
          contentType: TYPES[ext],
          multipart: file.size > 25 * 1024 * 1024,
          onUploadProgress: (p) => setPct(Math.round(p.percentage)),
        });
      } else {
        const r = await fetch(`/api/share/${view.via}/${token}/video/local?id=${start.id}&pathname=${encodeURIComponent(pathname)}`, { method: "PUT", body: file });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Upload failed. Please try again.");
      }
      setPhase("checking");
      const fin = await fetch(`/api/share/${view.via}/${token}/video/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: start.id, pathname }),
      });
      const data = await fin.json().catch(() => ({}));
      if (!fin.ok) throw new Error(data.error || "We couldn't use that video. Please try again.");
      setResult(data);
      setPhase("done");
    } catch (e) {
      setError((e as Error).message || "Upload failed. Please try again.");
      setPhase("form");
    }
  }

  if (phase === "done" && result) {
    return (
      <div>
        <p className="font-display text-2xl font-bold">Thank you! 🎉</p>
        {result.code ? <RewardCode code={result.code} /> : result.note ? <p className="mt-2">{result.note}</p> : null}
        {result.consentUrl && site && <ConsentShare url={result.consentUrl} />}
        <p className="mt-4 text-sm text-muted">Changed your mind? Email us and we&apos;ll take it down.</p>
      </div>
    );
  }

  const busy = phase !== "form";
  return (
    <div className="space-y-4">
      <details className="rounded-2xl bg-sun/30 p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Filming tips</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {FILM_TIPS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
      <div>
        <label htmlFor="rv-file" className="font-bold">
          Your video
        </label>
        <p className="text-sm text-muted">10 seconds to 5 minutes, up to 200 MB. Normal (1080p) video works best, not 4K.</p>
        <input id="rv-file" type="file" accept="video/*" disabled={busy} className="mt-1 block w-full text-sm" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      </div>
      <Field id="rv-name" label="Name to show with it" placeholder="Sarah K." value={name} onChange={setName} max={40} />
      <Stars value={rating} onChange={setRating} optional />
      <Field id="rv-body" label="Anything to add? (optional)" value={body} onChange={setBody} max={600} multiline />
      <Field id="rv-context" label="What was the occasion? (optional)" placeholder="For my dad's 60th" value={context} onChange={setContext} max={80} />
      <div className="space-y-3 rounded-2xl border-2 border-line p-3">
        <Box checked={rights} onChange={setRights}>
          <b>Required:</b> {BOX_RIGHTS}
        </Box>
        <Box checked={people} onChange={setPeople}>
          <b>Required:</b> {BOX_PEOPLE}
        </Box>
        <Box checked={site} onChange={setSite}>
          <b>Needed for the free-song code:</b> {BOX_MARKETING_VIDEO} See our {termsLink}.
        </Box>
        {site && (
          <Box checked={ads} onChange={setAds}>
            <b>Optional:</b> {BOX_ADS}
          </Box>
        )}
      </div>
      {site && (
        <Field
          id="rv-sign"
          label="Are you in the video? Sign with your full name (optional)"
          hint="Everyone else in it can sign from a link you'll get next."
          value={signName}
          onChange={setSignName}
          max={80}
        />
      )}
      {error && <p className="text-sm font-semibold text-pink-dark">{error}</p>}
      <button type="button" onClick={submit} disabled={busy} className="btn-primary w-full">
        {phase === "uploading" ? `Uploading… ${pct}%` : phase === "checking" ? "Checking your video… (up to a minute)" : "Share my video"}
      </button>
      <p className="text-xs text-muted">{REWARD_PROMISE} One free-song code per song.</p>
    </div>
  );
}

function ConsentShare({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const text = "You're in a reaction video for a funny song. Tap to watch it and say if it's OK to share:";
    if (navigator.share) {
      try {
        await navigator.share({ text, url });
        return;
      } catch {
        /* closed the share sheet */
      }
    }
    await navigator.clipboard?.writeText(url);
    setCopied(true);
  }
  return (
    <div className="mt-4 rounded-2xl border-2 border-ink p-4">
      <p className="font-semibold">One more step: text this to everyone in the video</p>
      <p className="mt-1 text-sm text-muted">
        We only ever show a reaction once each grown-up you can see in it says OK. They watch it and sign from this link.
      </p>
      <button type="button" onClick={share} className="btn-primary mt-3 w-full">
        {copied ? "Link copied ✓" : "📲 Send the link"}
      </button>
      <p className="mt-2 break-all text-xs text-muted">{url}</p>
    </div>
  );
}

function TextForm({ token, view, kind, adult }: { token: string; view: OpenView; kind: "review" | "thank_you"; adult?: boolean | null }) {
  const thanks = kind === "thank_you";
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [name, setName] = useState(thanks ? view.recipientName : "");
  const [context, setContext] = useState("");
  const [site, setSite] = useState(false);
  const [ads, setAds] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit() {
    setError("");
    if (!thanks && !rating) return setError("Pick a star rating.");
    if (body.trim().length < 2) return setError("Write a few words.");
    if (!thanks && !name.trim()) return setError("Add the name to show with it, like Sarah K.");
    if (!thanks && !site) return setError("Tick the box so we can show your review.");
    setBusy(true);
    try {
      const r = await fetch(`/api/share/${view.via}/${token}/text`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, rating: thanks ? undefined : rating, body, displayName: name, context, siteOk: site, adsOk: site && ads, adult: adult ?? undefined }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Couldn't send it. Please try again.");
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div>
        <p className="font-display text-2xl font-bold">{thanks ? "Sent! 💌" : "Thank you! ⭐"}</p>
        <p className="mt-2">{thanks ? `${view.from || "They"} will see your note on their song page.` : "We read every review."}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!thanks && <Stars value={rating} onChange={setRating} />}
      <Field
        id={`${kind}-body`}
        label={thanks ? `Your note to ${view.from || "them"}` : "Your review"}
        placeholder={thanks ? "I can't stop laughing. Thank you!" : undefined}
        value={body}
        onChange={setBody}
        max={600}
        multiline
      />
      <Field id={`${kind}-name`} label={thanks ? "Sign it" : "Name to show with it"} placeholder="Sarah K." value={name} onChange={setName} max={40} />
      {!thanks && <Field id={`${kind}-context`} label="What was the occasion? (optional)" placeholder="For my dad's 60th" value={context} onChange={setContext} max={80} />}
      <div className="space-y-3 rounded-2xl border-2 border-line p-3">
        <Box checked={site} onChange={setSite}>
          <b>{thanks ? "Optional:" : "Required:"}</b> {BOX_MARKETING_REVIEW} See our {termsLink}.
        </Box>
        {site && (
          <Box checked={ads} onChange={setAds}>
            <b>Optional:</b> {BOX_ADS}
          </Box>
        )}
      </div>
      {!thanks && <p className="text-xs text-muted">Written reviews don&apos;t get a code. Every honest review helps, good or bad.</p>}
      {error && <p className="text-sm font-semibold text-pink-dark">{error}</p>}
      <button type="button" onClick={submit} disabled={busy} className="btn-primary w-full">
        {busy ? "Sending…" : thanks ? "Send my thank-you" : "Post my review"}
      </button>
    </div>
  );
}
