"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { readUtm } from "./UtmCapture";
import { PACKS, PACK_SIZES, type PackSize } from "@/lib/config";

const PACK_KEY = "nst_pack";
const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
function forgetPack() {
  try {
    localStorage.removeItem(PACK_KEY);
  } catch {
    /* storage blocked */
  }
}

type Lyrics = { title: string; verse1: string[]; preChorus: string[]; chorus: string[]; verse2: string[]; outro: string[] };
type EditState = { title: string; verse1: string; preChorus: string; chorus: string; verse2: string; outro: string };
const SECTIONS = [
  { key: "verse1", label: "Verse 1" },
  { key: "preChorus", label: "Pre-chorus (sung twice)" },
  { key: "chorus", label: "Chorus (sung twice)" },
  { key: "verse2", label: "Verse 2" },
  { key: "outro", label: "Spoken outro" },
] as const;
type Draft = {
  token: string;
  status: string;
  lyrics: Lyrics;
  breakLabel: string;
  regensLeft: number;
  recipientName: string;
  versions: number; // lyric versions saved so far (first draft + rewrites)
  version: number; // the one showing, counted from 0
};
type StyleOpt = { key: string; label: string; blurb: string };

const TONE_HELP: Record<string, string> = {
  Sweet: "Warm and loving, with gentle jokes",
  Playful: "Silly and teasing",
  Roast: "A cheeky roast that still ends with love",
};

const DETAIL_MAX = 150;
const LOADING_LINES = [
  "Warming up the band…",
  "Finding words that rhyme with your details…",
  "Writing a chorus they'll be humming…",
  "Adding a dramatic key change…",
];

export default function CreateFlow({
  occasions,
  tones,
  styles,
}: {
  occasions: string[];
  tones: string[];
  styles: StyleOpt[];
}) {
  const params = useSearchParams();
  const [step, setStep] = useState<"form" | "lyrics">("form");
  const [form, setForm] = useState({
    recipientName: "",
    relationship: "",
    occasion: "",
    tone: "",
    style: "",
    voice: "",
    details: ["", "", ""],
    buyerEmail: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState("");
  const [busy, setBusy] = useState<"" | "lyrics" | "regen" | "save" | "pay" | "version">("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loadingLine, setLoadingLine] = useState(0);
  const [packSize, setPackSize] = useState<PackSize>(1);
  // A song pack with songs left: the buyer can use one instead of paying.
  const [pack, setPack] = useState<{ token: string; left: number; total: number } | null>(null);

  useEffect(() => {
    let token = params.get("pack");
    try {
      if (token) localStorage.setItem(PACK_KEY, token);
      else token = localStorage.getItem(PACK_KEY);
    } catch {
      /* storage blocked: the ?pack= link still works */
    }
    if (!token) return;
    const packToken = token;
    fetch(`/api/pack/${encodeURIComponent(packToken)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { left: number; total: number; email: string } | null) => {
        if (d && d.left > 0) {
          setPack({ token: packToken, left: d.left, total: d.total });
          setForm((f) => (f.buyerEmail ? f : { ...f, buyerEmail: d.email }));
        } else {
          forgetPack();
        }
      })
      .catch(() => {});
  }, [params]);

  // Resume a draft (back from Stripe, or a refresh).
  useEffect(() => {
    const token = params.get("draft");
    if (!token) return;
    fetch(`/api/lyrics?token=${encodeURIComponent(token)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Draft | null) => {
        if (d?.lyrics) {
          if (d.status !== "draft" && d.status !== "checkout") {
            window.location.replace(`/song/${d.token}`);
            return;
          }
          setDraft(d);
          setEdit(toEdit(d.lyrics));
          setStep("lyrics");
        }
      })
      .catch(() => {});
  }, [params]);

  useEffect(() => {
    if (busy !== "lyrics" && busy !== "regen") return;
    const id = setInterval(() => setLoadingLine((n) => (n + 1) % LOADING_LINES.length), 2500);
    return () => clearInterval(id);
  }, [busy]);

  const set = (k: keyof typeof form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };
  const setDetail = (i: number, v: string) => {
    setForm((f) => ({ ...f, details: f.details.map((d, j) => (j === i ? v : d)) }));
    setErrors((e) => ({ ...e, [`detail${i}`]: "" }));
  };

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!form.recipientName.trim()) e.recipientName = "Add their first name or nickname.";
    if (!form.relationship.trim()) e.relationship = "Tell us how you know them.";
    if (!form.occasion) e.occasion = "Pick an occasion.";
    if (!form.tone) e.tone = "Pick a tone.";
    if (!form.style) e.style = "Pick a music style.";
    if (!form.voice) e.voice = "Pick a voice.";
    form.details.forEach((d, i) => {
      if (d.length > DETAIL_MAX) e[`detail${i}`] = `Keep each detail under ${DETAIL_MAX} characters.`;
    });
    if (!form.buyerEmail.trim()) e.buyerEmail = "Add your email so we can send the song.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.buyerEmail.trim())) e.buyerEmail = "Check your email address.";
    return e;
  }

  async function submitForm(ev: React.FormEvent) {
    ev.preventDefault();
    setBanner("");
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      const first = document.querySelector(`[data-field="${Object.keys(e)[0]}"]`);
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setBusy("lyrics");
    try {
      const res = await fetch("/api/lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, details: form.details.filter((d) => d.trim()), utm: readUtm() }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.fields) setErrors(remapDetailErrors(data.fields, form.details));
        setBanner(data.error || "Something went wrong. Please try again.");
        return;
      }
      setDraft(data);
      setEdit(toEdit(data.lyrics));
      setDirty(false);
      setStep("lyrics");
      const url = new URL(window.location.href);
      url.searchParams.set("draft", data.token);
      window.history.replaceState(null, "", url.toString());
      window.scrollTo({ top: 0 });
    } catch {
      setBanner("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy("");
    }
  }

  async function regenerate() {
    if (!draft) return;
    setBanner("");
    setBusy("regen");
    try {
      const res = await fetch("/api/lyrics/regenerate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: draft.token }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner(data.error || "Couldn't rewrite right now.");
        if (typeof data.regensLeft === "number") setDraft({ ...draft, regensLeft: data.regensLeft });
        return;
      }
      setDraft(data);
      setEdit(toEdit(data.lyrics));
      setDirty(false);
    } catch {
      setBanner("We couldn't reach the server. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function switchVersion(v: number) {
    if (!draft || v === draft.version) return;
    // Keep any hand edits: they are saved into the version being left.
    if (dirty && !(await saveEdits())) return;
    setBanner("");
    setBusy("version");
    try {
      const res = await fetch("/api/lyrics/version", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: draft.token, version: v }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner(data.error || "Couldn't switch versions.");
        return;
      }
      setDraft(data);
      setEdit(toEdit(data.lyrics));
      setDirty(false);
      setErrors({});
    } catch {
      setBanner("We couldn't reach the server. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function saveEdits(): Promise<boolean> {
    if (!draft || !edit) return false;
    setBanner("");
    setErrors({});
    setBusy("save");
    try {
      const res = await fetch("/api/lyrics", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: draft.token, lyrics: fromEdit(edit) }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.fields) setErrors(data.fields);
        setBanner(data.error || "Couldn't save your edits.");
        return false;
      }
      setDraft(data);
      setEdit(toEdit(data.lyrics));
      setDirty(false);
      return true;
    } catch {
      setBanner("We couldn't reach the server. Try again.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function pay() {
    if (!draft) return;
    if (dirty && !(await saveEdits())) return;
    setBusy("pay");
    setBanner("");
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: draft.token, pack: packSize }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        if (data.fields) setErrors(data.fields);
        setBanner(data.error || "Couldn't start checkout. Please try again.");
        setBusy("");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setBanner("We couldn't reach the server. Try again.");
      setBusy("");
    }
  }

  async function spendPackSong() {
    if (!draft || !pack) return;
    if (dirty && !(await saveEdits())) return;
    setBusy("pay");
    setBanner("");
    try {
      const res = await fetch("/api/pack/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: draft.token, pack: pack.token }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        if (data.fields) setErrors(data.fields);
        if (res.status === 409 && /no songs left/.test(data.error || "")) {
          setPack(null);
          forgetPack();
        }
        setBanner(data.error || "Couldn't use your pack song. Please try again.");
        setBusy("");
        return;
      }
      if (pack.left <= 1) forgetPack();
      window.location.assign(data.url);
    } catch {
      setBanner("We couldn't reach the server. Try again.");
      setBusy("");
    }
  }

  const selectedStyle = useMemo(() => styles.find((s) => s.key === form.style), [styles, form.style]);

  // ---------------- lyric preview ----------------
  if (step === "lyrics" && draft && edit) {
    const working = busy !== "";
    return (
      <div className="pb-10">
        <p className="text-sm font-semibold text-pink-dark">Step 2 of 3 · Free preview</p>
        <h1 className="font-display mt-1 text-3xl font-bold">Your lyrics for {draft.recipientName}</h1>
        <p className="mt-2 text-muted">
          Read them out loud. Tap any line to edit it, or get a fresh version. Nothing is charged yet.
        </p>

        {banner && <Banner text={banner} />}

        <div className={`mt-5 rounded-3xl border-2 border-ink bg-card p-4 shadow-[0_6px_0_var(--ink)] ${busy === "regen" ? "opacity-50" : ""}`}>
          <LyricField
            label="Song title"
            id="title"
            value={edit.title}
            rows={1}
            error={errors.title}
            onChange={(v) => {
              setEdit({ ...edit, title: v });
              setDirty(true);
            }}
          />
          {SECTIONS.map((sec) => (
            <div key={sec.key}>
              {sec.key === "outro" && (
                <div className="my-3 rounded-xl bg-sun/30 px-3 py-2 text-center text-sm font-semibold">
                  🎸 {draft.breakLabel}, then the final chorus again
                </div>
              )}
              <LyricField
                label={sec.label}
                id={sec.key}
                rows={sec.key === "outro" ? 2 : 4}
                value={edit[sec.key]}
                error={errors[sec.key]}
                onChange={(v) => {
                  setEdit({ ...edit, [sec.key]: v });
                  setDirty(true);
                }}
              />
            </div>
          ))}
          {dirty && (
            <button type="button" onClick={saveEdits} disabled={working} className="btn-secondary mt-2 w-full">
              {busy === "save" ? "Checking…" : "Save my edits"}
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={regenerate}
            disabled={working || draft.regensLeft <= 0}
            className="btn-secondary"
          >
            {busy === "regen" ? LOADING_LINES[loadingLine] : "🔄 Write a different version"}
          </button>
          <p className="text-xs text-muted">
            {draft.regensLeft > 0
              ? `${draft.regensLeft} rewrite${draft.regensLeft === 1 ? "" : "s"} left. Hand edits are unlimited.`
              : "No rewrites left, but you can still edit any line by hand."}
          </p>
          {draft.versions > 1 && (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2" role="group" aria-label="Your lyric versions">
              <span className="text-sm font-semibold">Your versions:</span>
              {Array.from({ length: draft.versions }, (_, v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => switchVersion(v)}
                  disabled={working}
                  aria-pressed={v === draft.version}
                  aria-label={`Version ${v + 1}${v === 0 ? " (first draft)" : ""}`}
                  className={`h-9 min-w-9 rounded-full border-2 border-ink px-3 text-sm font-bold transition ${
                    v === draft.version ? "bg-ink text-cream" : "bg-card hover:bg-sun/40"
                  }`}
                >
                  {v + 1}
                </button>
              ))}
            </div>
          )}
          {draft.versions > 1 && (
            <p className="text-xs text-muted">Tap a number to go back to that version. Switching is free.</p>
          )}
        </div>

        <div className="mt-8 rounded-3xl bg-ink p-5 text-cream">
          <p className="font-display text-2xl font-bold">Love it? Make it a song.</p>
          <ul className="mt-2 space-y-1 text-sm opacity-90">
            <li>🎧 A full produced song, up to 2.5 minutes long</li>
            <li>📩 MP3 + lyrics, emailed to you in minutes</li>
            <li>🔁 One free re-roll if you want a new take</li>
            <li>🎁 A gift link they tap to unwrap</li>
          </ul>
          {pack ? (
            <>
              <p className="mt-4 rounded-2xl bg-cream/10 px-3 py-2 text-sm">
                🎟️ You have <strong>{pack.left}</strong> of {pack.total} songs left in your pack.
              </p>
              <button type="button" onClick={spendPackSong} disabled={working} className="btn-primary mt-3 w-full text-lg">
                {busy === "pay" ? "Starting your song…" : busy === "save" ? "Checking your edits…" : "Make my song · use 1 pack song"}
              </button>
              <p className="mt-3 text-center text-xs opacity-80">
                These exact lyrics are locked in when you use a song. Songs are written and sung by AI. By continuing you
                agree to our <a href="/terms" className="underline">Terms</a> and{" "}
                <a href="/refunds" className="underline">Refund policy</a>.
              </p>
            </>
          ) : (
            <>
              <fieldset className="mt-4">
                <legend className="text-sm font-semibold">Songs for more people? Save with a pack.</legend>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {PACK_SIZES.map((n) => {
                    const p = PACKS[n];
                    const on = packSize === n;
                    return (
                      <label
                        key={n}
                        className={`relative cursor-pointer rounded-2xl border-2 px-1 pb-2 pt-3 text-center transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-sun ${
                          on ? "border-sun bg-cream text-ink" : "border-cream/30 hover:border-cream/70"
                        }`}
                      >
                        <input
                          type="radio"
                          name="pack"
                          value={n}
                          checked={on}
                          onChange={() => setPackSize(n)}
                          className="sr-only"
                        />
                        {n === 5 && (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-sun px-2 text-[10px] font-bold uppercase text-ink">
                            Best value
                          </span>
                        )}
                        <span className="block text-sm font-semibold">
                          {n} song{n === 1 ? "" : "s"}
                        </span>
                        <span className="font-display block text-2xl font-bold">{dollars(p.cents)}</span>
                        <span className={`block text-[11px] ${on ? "text-muted" : "opacity-70"}`}>
                          {n === 1 ? "one song" : `${dollars(Math.round(p.cents / n))} each`}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {packSize > 1 && (
                  <p className="mt-2 text-xs opacity-90">
                    This song starts right away. Make the other {packSize - 1} whenever you like from your pack link. They
                    don&apos;t expire.
                  </p>
                )}
              </fieldset>
              <button type="button" onClick={pay} disabled={working} className="btn-primary mt-4 w-full text-lg">
                {busy === "pay"
                  ? "Opening secure checkout…"
                  : busy === "save"
                    ? "Checking your edits…"
                    : packSize === 1
                      ? `Make my song · ${dollars(PACKS[1].cents)}`
                      : `Get ${packSize} songs · ${dollars(PACKS[packSize].cents)}`}
              </button>
              <p className="mt-3 text-center text-xs opacity-80">
                Secure payment by Stripe. These exact lyrics are locked in when you pay. Songs are written and sung by AI. By
                paying you agree to our{" "}
                <a href="/terms" className="underline">Terms</a> and{" "}
                <a href="/refunds" className="underline">Refund policy</a>.
              </p>
            </>
          )}
        </div>

        <button
          type="button"
          className="mt-6 w-full text-center text-sm text-muted underline"
          onClick={() => {
            setStep("form");
            setDraft(null);
            const url = new URL(window.location.href);
            url.searchParams.delete("draft");
            window.history.replaceState(null, "", url.toString());
          }}
        >
          Start over with different details
        </button>
      </div>
    );
  }

  // ---------------- form ----------------
  return (
    <form onSubmit={submitForm} noValidate className="pb-10">
      <p className="text-sm font-semibold text-pink-dark">Step 1 of 3</p>
      <h1 className="font-display mt-1 text-3xl font-bold">Who&apos;s the song for?</h1>
      <p className="mt-2 text-muted">Takes about a minute. You&apos;ll see the lyrics free before paying.</p>

      {banner && <Banner text={banner} />}

      <Section>
        <Text
          id="recipientName"
          label="Their first name or nickname"
          placeholder="e.g. Biscuit, Grandma Jo, Big Mike"
          value={form.recipientName}
          error={errors.recipientName}
          onChange={(v) => set("recipientName", v)}
          maxLength={40}
          autoComplete="off"
        />
        <Text
          id="relationship"
          label="How do you know them?"
          placeholder="e.g. my husband, our dog, my best friend since 3rd grade"
          value={form.relationship}
          error={errors.relationship}
          onChange={(v) => set("relationship", v)}
          maxLength={60}
          autoComplete="off"
        />
        <Choice
          id="occasion"
          label="Occasion"
          options={occasions.map((o) => ({ value: o, label: o }))}
          value={form.occasion}
          error={errors.occasion}
          onChange={(v) => set("occasion", v)}
        />
      </Section>

      <Section>
        <Choice
          id="tone"
          label="Tone"
          options={tones.map((t) => ({ value: t, label: t, hint: TONE_HELP[t] }))}
          value={form.tone}
          error={errors.tone}
          onChange={(v) => set("tone", v)}
          stacked
        />
      </Section>

      <Section>
        <fieldset data-field="details">
          <legend className="font-bold">Up to 3 details</legend>
          <p className="text-sm text-muted">
            Funny moments, inside jokes or favorite memories. The more specific, the better the song.
          </p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="mt-3" data-field={`detail${i}`}>
              <label htmlFor={`detail${i}`} className="sr-only">
                Detail {i + 1}
              </label>
              <textarea
                id={`detail${i}`}
                rows={2}
                maxLength={DETAIL_MAX + 20}
                value={form.details[i]}
                onChange={(e) => setDetail(i, e.target.value)}
                placeholder={
                  [
                    "e.g. Jumped on the counter and ate the whole Christmas ham",
                    "e.g. Sings in the shower louder than the smoke alarm",
                    "e.g. Our beach trip every July, and he still forgets the sunscreen",
                  ][i]
                }
                aria-invalid={Boolean(errors[`detail${i}`])}
                aria-describedby={errors[`detail${i}`] ? `detail${i}-err` : undefined}
                className={`w-full rounded-xl border-2 bg-white px-3 py-2 text-base ${errors[`detail${i}`] ? "border-pink" : "border-line"}`}
              />
              <div className="flex justify-between text-xs">
                <span id={`detail${i}-err`} className="text-pink-dark font-semibold">
                  {errors[`detail${i}`]}
                </span>
                <span className={form.details[i].length > DETAIL_MAX ? "text-pink-dark font-semibold" : "text-muted"}>
                  {form.details[i].length}/{DETAIL_MAX}
                </span>
              </div>
            </div>
          ))}
        </fieldset>
      </Section>

      <Section>
        <Choice
          id="style"
          label="Music style"
          options={styles.map((s) => ({ value: s.key, label: s.label, hint: s.blurb }))}
          value={form.style}
          error={errors.style}
          onChange={(v) => set("style", v)}
          stacked
        />
        <Choice
          id="voice"
          label="Singer's voice"
          options={[
            { value: "female", label: "Female" },
            { value: "male", label: "Male" },
          ]}
          value={form.voice}
          error={errors.voice}
          onChange={(v) => set("voice", v)}
        />
        {selectedStyle && form.voice && (
          <p className="text-sm text-muted">
            🎶 {selectedStyle.label} with a {form.voice} singer. Nice.
          </p>
        )}
      </Section>

      <Section>
        <Text
          id="buyerEmail"
          type="email"
          label="Your email"
          placeholder="you@example.com"
          hint="We send your song link here. No spam."
          value={form.buyerEmail}
          error={errors.buyerEmail}
          onChange={(v) => set("buyerEmail", v)}
          autoComplete="email"
          inputMode="email"
        />
      </Section>

      <button type="submit" disabled={busy !== ""} className="btn-primary mt-6 w-full text-lg">
        {busy === "lyrics" ? LOADING_LINES[loadingLine] : "Write my lyrics (free) ✍️"}
      </button>
      <p className="mt-3 text-center text-xs text-muted">Songs are written and sung by AI.</p>
    </form>
  );
}

// ---------- helpers ----------

function toEdit(l: Lyrics): EditState {
  return {
    title: l.title,
    verse1: l.verse1.join("\n"),
    preChorus: l.preChorus.join("\n"),
    chorus: l.chorus.join("\n"),
    verse2: l.verse2.join("\n"),
    outro: l.outro.join("\n"),
  };
}
function fromEdit(e: EditState): Lyrics {
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  return {
    title: e.title.trim(),
    verse1: lines(e.verse1),
    preChorus: lines(e.preChorus),
    chorus: lines(e.chorus),
    verse2: lines(e.verse2),
    outro: lines(e.outro),
  };
}
/** The server numbers details after dropping blanks; map back to the box the buyer typed in. */
function remapDetailErrors(fields: Record<string, string>, details: string[]) {
  const nonEmpty = details.map((d, i) => (d.trim() ? i : -1)).filter((i) => i >= 0);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    const m = /^detail(\d)$/.exec(k);
    out[m ? `detail${nonEmpty[Number(m[1])] ?? m[1]}` : k] = v;
  }
  return out;
}

function Banner({ text }: { text: string }) {
  return (
    <div role="alert" className="mt-4 rounded-2xl border-2 border-pink bg-pink/10 px-4 py-3 font-semibold text-pink-dark">
      {text}
    </div>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return <div className="mt-5 space-y-4 rounded-3xl border border-line bg-card p-4">{children}</div>;
}

function Text(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  hint?: string;
  type?: string;
  maxLength?: number;
  autoComplete?: string;
  inputMode?: "email" | "text";
}) {
  return (
    <div data-field={props.id}>
      <label htmlFor={props.id} className="font-bold">
        {props.label}
      </label>
      {props.hint && <p className="text-sm text-muted">{props.hint}</p>}
      <input
        id={props.id}
        type={props.type || "text"}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        aria-invalid={Boolean(props.error)}
        aria-describedby={props.error ? `${props.id}-err` : undefined}
        className={`mt-1 w-full rounded-xl border-2 bg-white px-3 py-3 text-base ${props.error ? "border-pink" : "border-line"}`}
      />
      {props.error && (
        <p id={`${props.id}-err`} className="mt-1 text-sm font-semibold text-pink-dark">
          {props.error}
        </p>
      )}
    </div>
  );
}

function Choice(props: {
  id: string;
  label: string;
  options: { value: string; label: string; hint?: string }[];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  stacked?: boolean;
}) {
  return (
    <fieldset data-field={props.id} aria-describedby={props.error ? `${props.id}-err` : undefined}>
      <legend className="font-bold">{props.label}</legend>
      <div className={`mt-2 ${props.stacked ? "grid gap-2" : "flex flex-wrap gap-2"}`}>
        {props.options.map((o) => {
          const on = props.value === o.value;
          return (
            <label
              key={o.value}
              className={`cursor-pointer rounded-2xl border-2 px-4 py-2.5 transition ${
                on ? "border-pink bg-pink/10" : "border-line bg-white"
              } ${props.stacked ? "block" : "inline-block"}`}
            >
              <input
                type="radio"
                name={props.id}
                value={o.value}
                checked={on}
                onChange={() => props.onChange(o.value)}
                className="sr-only"
              />
              <span className="font-semibold">{o.label}</span>
              {o.hint && <span className="block text-sm text-muted">{o.hint}</span>}
            </label>
          );
        })}
      </div>
      {props.error && (
        <p id={`${props.id}-err`} className="mt-1 text-sm font-semibold text-pink-dark">
          {props.error}
        </p>
      )}
    </fieldset>
  );
}

function LyricField(props: {
  label: string;
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  rows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Grow with the text so wrapped lines on a phone are never hidden.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  return (
    <div className="mt-3 first:mt-0" data-field={props.id}>
      <label htmlFor={`ly-${props.id}`} className="text-xs font-bold uppercase tracking-wide text-muted">
        {props.label}
      </label>
      <textarea
        id={`ly-${props.id}`}
        ref={ref}
        rows={props.rows ?? 4}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={Boolean(props.error)}
        className={`mt-1 w-full resize-none overflow-hidden rounded-xl border-2 bg-cream/50 px-3 py-2 text-base leading-relaxed ${
          props.rows === 1 ? "font-display text-xl font-bold" : ""
        } ${props.error ? "border-pink" : "border-transparent focus:border-line"}`}
      />
      {props.error && <p className="text-sm font-semibold text-pink-dark">{props.error}</p>}
    </div>
  );
}
