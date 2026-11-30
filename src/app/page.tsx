import Link from "next/link";
import { BRAND } from "@/lib/config";
import DemoPlayer from "@/components/DemoPlayer";
import LyricsSheet from "@/components/LyricsSheet";
import { DEMO_LYRICS } from "@/lib/demoLyrics";

const FAQ = [
  {
    q: "How fast do I get my song?",
    a: "Your lyrics appear on screen in seconds, free. After you pay, the song is usually ready in a few minutes. We email you the link too.",
  },
  {
    q: "Who writes and sings it?",
    a: "AI does. We use AI to write the lyrics from your details and to produce and sing the song. You see and approve every word before you pay.",
  },
  {
    q: "Can I change the lyrics?",
    a: "Yes. You can rewrite them up to 3 times with one tap, and edit any line by hand before you pay.",
  },
  {
    q: "What if I don't love it?",
    a: "Every order includes one free re-roll: same lyrics, a brand-new performance. If it's still not right, ask for a refund within 7 days.",
  },
  {
    q: "What do I get?",
    a: "A private page with your song, an MP3 download and the lyrics. It's perfect for a text, a card, or playing at dinner. Links last 30 days, so download your MP3.",
  },
  {
    q: "Can it sound like a famous singer?",
    a: "No. We don't imitate real artists or use real song titles. Pick a style (power ballad, country, pop-punk, crooner or hip-hop) and we'll nail the vibe.",
  },
];

const STEPS = [
  { emoji: "✍️", title: "Tell us about them", body: "Their name, the occasion, and up to 3 funny details." },
  { emoji: "👀", title: "Read your lyrics free", body: "Tweak them, rewrite them, make them perfect." },
  { emoji: "🎧", title: "Get your song", body: "Pay $29 and download your MP3 in minutes." },
];

const SAMPLES = [
  { src: "/demos/power-ballad.mp3", label: "80s power ballad, male vocal" },
  { src: "/demos/country.mp3", label: "Upbeat country, female vocal" },
  { src: "/demos/pop-punk.mp3", label: "Emo pop-punk band" },
  { src: "/demos/diva-ballad.mp3", label: "Diva power ballad, female vocal" },
];

export default function Home() {
  return (
    <div className="mx-auto max-w-3xl px-4">
      {/* Hero */}
      <section className="pt-4 pb-10 text-center">
        <p className="inline-block rounded-full bg-sun/40 px-3 py-1 text-sm font-semibold">
          🎁 A gift they&apos;ll actually talk about
        </p>
        <h1 className="font-display mt-4 text-4xl leading-tight font-bold sm:text-5xl">
          A funny custom song
          <br />
          about someone you love
        </h1>
        <p className="mx-auto mt-4 max-w-md text-lg text-muted">
          Give us their name and a few funny details. We&apos;ll turn them into a full song, ready in minutes.
        </p>

        <div className="mx-auto mt-7 max-w-md rounded-3xl border-2 border-ink bg-card p-4 text-left shadow-[0_6px_0_var(--ink)]">
          <p className="text-sm font-semibold text-muted">Real example · modern country · 2:20</p>
          <p className="font-display mt-1 text-xl font-bold">&ldquo;{DEMO_LYRICS.title}&rdquo; 🐶🍖</p>
          <p className="mt-1 text-sm text-muted">
            Details given: the dog jumped on the counter and ate the whole Christmas ham.
          </p>
          <div className="mt-3">
            <DemoPlayer src="/demos/biscuit-country.mp3" label="Play the Biscuit demo" />
          </div>
          <details className="mt-4 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm font-bold text-pink-dark">Read the lyrics</summary>
            <div className="mt-3 text-sm">
              <LyricsSheet lyrics={DEMO_LYRICS} breakLabel="Guitar break" />
            </div>
          </details>
        </div>

        <div className="mt-8 flex flex-col items-center gap-3">
          <Link href="/create" className="btn-primary w-full max-w-xs text-lg">
            Make my song 🎤
          </Link>
          <p className="text-sm text-muted">
            <strong className="text-ink">$29</strong> · See your lyrics free before you pay
          </p>
          <p className="text-sm text-muted">Songs are written and sung by AI.</p>
        </div>
      </section>

      {/* How it works */}
      <section className="py-10" aria-labelledby="how">
        <h2 id="how" className="font-display text-center text-3xl font-bold">
          How it works
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-line bg-card p-5">
              <div className="text-3xl" aria-hidden>
                {s.emoji}
              </div>
              <p className="mt-2 font-bold">
                {i + 1}. {s.title}
              </p>
              <p className="mt-1 text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* More styles */}
      <section className="py-10" aria-labelledby="styles">
        <h2 id="styles" className="font-display text-center text-3xl font-bold">
          Same story, different styles
        </h2>
        <p className="mt-2 text-center text-muted">The same Biscuit story in 4 more styles (short versions). Pick the one that fits them best.</p>
        <div className="mt-6 grid gap-3">
          {SAMPLES.map((s) => (
            <div key={s.src} className="rounded-2xl border border-line bg-card p-4">
              <p className="mb-2 font-semibold">{s.label}</p>
              <DemoPlayer src={s.src} label={`Play ${s.label}`} compact />
            </div>
          ))}
        </div>
      </section>

      {/* Price */}
      <section className="py-10 text-center" aria-labelledby="price">
        <h2 id="price" className="font-display text-3xl font-bold">
          One price, everything included
        </h2>
        <div className="mx-auto mt-6 max-w-sm rounded-3xl border-2 border-ink bg-card p-6 shadow-[0_6px_0_var(--ink)]">
          <p className="font-display text-5xl font-bold">$29</p>
          <ul className="mt-4 space-y-2 text-left">
            <li>✅ A full custom song, up to 2.5 minutes</li>
            <li>✅ MP3 download plus the lyrics</li>
            <li>✅ Free lyric preview before you pay</li>
            <li>✅ One free re-roll if you want a new take</li>
          </ul>
          <p className="mt-4 text-sm text-muted">Songs are written and sung by AI.</p>
          <Link href="/create" className="btn-primary mt-5 w-full">
            Make my song
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-10" aria-labelledby="faq">
        <h2 id="faq" className="font-display text-center text-3xl font-bold">
          Questions
        </h2>
        <div className="mt-6 divide-y divide-line rounded-2xl border border-line bg-card">
          {FAQ.map((f) => (
            <details key={f.q} className="group p-4">
              <summary className="cursor-pointer list-none font-semibold flex items-center justify-between gap-4">
                {f.q}
                <span className="text-pink transition group-open:rotate-45" aria-hidden>
                  ＋
                </span>
              </summary>
              <p className="mt-2 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
        <div className="mt-10 text-center">
          <Link href="/create" className="btn-primary text-lg">
            Make my song 🎤
          </Link>
          <p className="mt-3 text-sm text-muted">
            Questions? <a className="underline" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>
          </p>
        </div>
      </section>
    </div>
  );
}
