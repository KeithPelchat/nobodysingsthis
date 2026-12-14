"use client";

import { useState } from "react";
import { BOX_ADS } from "@/lib/reactions/copy";

// For people in a reaction video: watch it, then say if Nobody Sings This may show it.
export default function ConsentForm(props: { token: string; recipientName: string; canWatch: boolean; withdrawn: boolean; signers: number }) {
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [site, setSite] = useState(false);
  const [ads, setAds] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"signed" | "withdrawn" | null>(props.withdrawn ? "withdrawn" : null);

  async function send(action: "sign" | "withdraw") {
    setError("");
    if (name.trim().length < 2) return setError("Type your full name.");
    if (action === "sign" && (!adult || !site)) return setError("Tick the first two boxes to say OK.");
    setBusy(true);
    try {
      const r = await fetch(`/api/consent/${props.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "sign" ? { action, name, adult: true, siteOk: true, adsOk: ads } : { action, name }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "That didn't work. Please try again.");
      setDone(action === "sign" ? "signed" : "withdrawn");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">
      <p className="text-sm font-semibold text-pink-dark">{props.recipientName ? `The song for ${props.recipientName}` : "A reaction video"}</p>
      <h1 className="font-display mt-1 text-3xl font-bold">You&apos;re in a reaction video 🎥</h1>
      <p className="mt-2 text-muted">
        Someone shared a video of a song reveal with Nobody Sings This. We only show it if everyone you can recognize in it
        says OK. Saying no is completely fine.
      </p>
      {props.canWatch ? (
        <video controls playsInline preload="metadata" src={`/api/consent/${props.token}/video`} className="mx-auto mt-4 max-h-[60vh] w-auto rounded-xl bg-ink" />
      ) : (
        <p className="mt-4 rounded-2xl bg-sun/30 p-3 text-sm">Our team is reviewing this video. You can still say OK or withdraw below.</p>
      )}

      {done === "signed" ? (
        <p className="mt-5 font-semibold">Thanks! You signed. You can withdraw any time from this same link.</p>
      ) : done === "withdrawn" ? (
        <p className="mt-5 font-semibold">This video is withdrawn. We won&apos;t use it, and we&apos;ll take down anything already posted.</p>
      ) : (
        <div className="mt-5 space-y-3">
          <div>
            <label htmlFor="c-name" className="font-bold">
              Your full name
            </label>
            <input id="c-name" className="mt-1 w-full rounded-xl border-2 border-line bg-white px-3 py-3 text-base" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            <span>I&apos;m in this video and I&apos;m 18 or older.</span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={site} onChange={(e) => setSite(e.target.checked)} />
            <span>
              Nobody Sings This may show this video on its website and social posts. We never show your name. See our{" "}
              <a href="/terms#reactions" className="underline" target="_blank">
                Terms
              </a>
              .
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={ads} onChange={(e) => setAds(e.target.checked)} />
            <span>Optional: {BOX_ADS}</span>
          </label>
          {error && <p className="text-sm font-semibold text-pink-dark">{error}</p>}
          <button type="button" onClick={() => send("sign")} disabled={busy} className="btn-primary w-full">
            {busy ? "Saving…" : "Yes, it's OK to share"}
          </button>
          <button type="button" onClick={() => send("withdraw")} disabled={busy} className="btn-secondary w-full">
            No, don&apos;t use this video
          </button>
          <p className="text-xs text-muted">Under 18? A parent or guardian can email us instead. {props.signers ? `${props.signers} ${props.signers === 1 ? "person has" : "people have"} signed so far.` : ""}</p>
        </div>
      )}
    </div>
  );
}
