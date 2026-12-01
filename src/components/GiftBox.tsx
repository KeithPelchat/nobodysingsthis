"use client";

import { useState } from "react";
import type { SongView } from "@/lib/songView";
import { GIFT_FROM_MAX, GIFT_NOTE_MAX } from "@/lib/config";

// Buyer-side: pick a take, add "From" and a note, get a link made for the recipient.
export default function GiftBox({
  token,
  view,
  onChange,
}: {
  token: string;
  view: SongView;
  onChange: (v: SongView) => void;
}) {
  const g = view.gift;
  const [take, setTake] = useState(g?.take ?? view.takes.length - 1);
  const [from, setFrom] = useState(g?.from ?? "");
  const [note, setNote] = useState(g?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(!g);

  const dirty = !g || g.take !== take || g.from !== from.trim() || g.note !== note.trim();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/song/${token}/gift`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, note, take }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(data.error || "Couldn't save the gift. Please try again.");
        return;
      }
      onChange(data as SongView);
      setEditing(false);
    } catch {
      setError("Couldn't reach us. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!g) return;
    try {
      await navigator.clipboard.writeText(g.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  async function share() {
    if (!g) return;
    const text = `🎁 I made you a song! Tap to unwrap it:`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `A song for ${view.recipientName}`, text, url: g.url });
      } catch {
        /* closed the share sheet */
      }
    } else {
      copy();
    }
  }

  return (
    <section id="gift" className="mt-6 scroll-mt-4 rounded-2xl border-2 border-ink bg-sun/25 p-4">
      <h2 className="font-display text-2xl font-bold">🎁 Send it as a gift</h2>
      <p className="mt-1 text-sm text-muted">
        Get a link just for {view.recipientName}. They&apos;ll see a wrapped present, tap to unwrap, and hear the song
        with your note. They won&apos;t see this page or your email.
      </p>

      {g && !editing ? (
        <div className="mt-4">
          <p className="text-sm font-semibold">Gift link for {view.recipientName}</p>
          <p className="mt-1 break-all rounded-xl border border-line bg-card px-3 py-2 font-mono text-sm select-all">
            {g.url}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={share} className="btn-primary">
              📤 Share
            </button>
            <button type="button" onClick={copy} className="btn-secondary">
              {copied ? "✅ Copied" : "📋 Copy link"}
            </button>
          </div>
          <p className="mt-3 text-sm text-muted">
            Sending: {view.takes.find((t) => t.n === g.take)?.label ?? "your song"} · From {g.from}
            {g.openedAt ? " · 🎉 Opened!" : ""}
          </p>
          <button type="button" onClick={() => setEditing(true)} className="mt-2 text-sm font-semibold underline">
            Change the take, name or note
          </button>
        </div>
      ) : (
        <form onSubmit={save} className="mt-4 space-y-4">
          {view.takes.length > 1 && (
            <fieldset>
              <legend className="font-semibold">Which version?</legend>
              <div className="mt-2 space-y-2">
                {view.takes.map((t) => (
                  <label
                    key={t.n}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 bg-card px-3 py-2 ${take === t.n ? "border-pink" : "border-line"}`}
                  >
                    <input
                      type="radio"
                      name="giftTake"
                      checked={take === t.n}
                      onChange={() => setTake(t.n)}
                      className="accent-pink"
                    />
                    <span className="font-semibold">{t.label}</span>
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">Not sure? Play both above first.</p>
            </fieldset>
          )}
          <label className="block">
            <span className="font-semibold">From</span>
            <input
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              maxLength={GIFT_FROM_MAX}
              placeholder="e.g. Mom, or The Smith Family"
              className="mt-1 w-full rounded-xl border-2 border-line bg-card px-3 py-2 text-base"
              required
            />
          </label>
          <label className="block">
            <span className="font-semibold">Note (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={GIFT_NOTE_MAX}
              rows={3}
              placeholder={`e.g. Merry Christmas, ${view.recipientName}! Turn it up.`}
              className="mt-1 w-full rounded-xl border-2 border-line bg-card px-3 py-2 text-base"
            />
            <span className="text-xs text-muted">
              {note.length}/{GIFT_NOTE_MAX}
            </span>
          </label>
          {error && (
            <p className="text-sm font-semibold text-pink-dark" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !from.trim() || (Boolean(g) && !dirty)} className="btn-primary flex-1">
              {busy ? "Wrapping…" : g ? "Save changes" : "🎁 Create gift link"}
            </button>
            {g && (
              <button type="button" onClick={() => setEditing(false)} className="btn-secondary">
                Cancel
              </button>
            )}
          </div>
          {g && <p className="text-xs text-muted">The link stays the same, so anyone you already sent it to gets the update.</p>}
        </form>
      )}
      {error && g && !editing && (
        <p className="mt-2 text-sm font-semibold text-pink-dark" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
