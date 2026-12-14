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
    a: "AI does, and we're proud of it. Claude (an AI from Anthropic) writes your lyrics from the details you give us. Eleven Music (an AI from ElevenLabs) writes the music and sings it. No musicians were harmed in the making of this song, and we never ask it to sound like a real artist. You see every word, and can change any of them, before you pay.",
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
    a: "A private page with your song, an MP3 download and the lyrics, plus a gift link to send them. Links last 30 days, so download your MP3.",
  },
  {
    q: "How do I give it to them?",
    a: "Tap \"Send it as a gift\" on your song page. Pick your favorite take, add a note, and text or DM them the gift link. They tap to unwrap it, read your note, hear the song and can save the MP3. They never see the price or your email.",
  },
  {
    q: "Can I make songs for several people?",
    a: "Yes. Get a song pack when you check out: 3 songs for $69 or 5 songs for $99. Your first song starts right away, and you make the rest whenever you like from your pack link. Pack songs don't expire.",
  },
  {
    q: "Can it sound like a famous singer?",
    a: "No. We don't imitate real artists or use real song titles. Pick a style (power ballad, country, pop-punk, crooner or hip-hop) and we'll nail the vibe.",
  },
];

const STEPS = [
  { emoji: "✍️", title: "Tell us about them", body: "Their name, the occasion, and up to 3 funny details." },
  { emoji: "👀", title: "Read your lyrics free", body: "Tweak them, rewrite them, make them perfect." },
  { emoji: "🎧", title: "Get your song", body: "Pay $29. Your song is ready in minutes." },
  { emoji: "🎁", title: "Send it as a gift", body: "Text them a gift link. They tap to unwrap it." },
];

const SAMPLES = [
  { src: "/demos/power-ballad.mp3", label: "80s power ballad, male vocal" },
  { src: "/demos/country.mp3", label: "Upbeat country, female vocal" },
  { src: "/demos/pop-punk.mp3", label: "Emo pop-punk band" },
  { src: "/demos/diva-ballad.mp3", label: "Diva power ballad, female vocal" },
];

const GIFT_STEPS = [
  { title: "Pick your favorite take", body: "Got a re-roll? Choose the version you love most." },
  { title: "Add a note from you", body: "“Merry Christmas, Mom! Sorry about the cookie jokes.”" },
  { title: "Text or DM the link", body: "They tap to unwrap, read your note, hear their song and save the MP3." },
];

/** A static picture of what the recipient gets: the text, then the unwrap screen. */
function GiftMock() {
  return (
    <div
      className="mx-auto w-full max-w-[290px] rounded-[2.2rem] border-4 border-ink bg-cream p-3 shadow-[0_6px_0_var(--ink)]"
      aria-label="Example: the recipient gets a text with a gift link, then taps to unwrap their song"
      role="img"
    >
      <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-pink px-3 py-2 text-sm text-white">
        I made you something 😂
      </div>
      <div className="mt-2 ml-auto max-w-[85%] overflow-hidden rounded-2xl border border-line bg-card text-left text-sm">
        <div className="bg-sun/40 py-3 text-center text-3xl" aria-hidden>
          🎁
        </div>
        <div className="px-3 py-2">
          <p className="font-bold">🎁 A song for Doreen</p>
          <p className="text-xs text-muted">From Sam. Tap to unwrap.</p>
        </div>
      </div>
      <div className="mt-3 rounded-2xl border-2 border-ink bg-card px-3 py-4 text-center">
        <p className="text-xs font-semibold text-pink-dark">Hey Doreen!</p>
        <p className="font-display text-lg leading-tight font-bold">Sam sent you a song</p>
        <p className="my-2 text-5xl" aria-hidden>
          🎁
        </p>
        <span className="inline-block rounded-full bg-pink px-4 py-1.5 text-sm font-bold text-white">Tap to unwrap</span>
      </div>
    </div>
  );
}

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
          Give us their name and a few funny details. We&apos;ll turn them into a full song, ready in minutes,
          with a gift link to send them.
        </p>

        <div className="mx-auto mt-7 max-w-md rounded-3xl border-2 border-ink bg-card p-4 text-left shadow-[0_6px_0_var(--ink)]">
          <p className="text-sm font-semibold text-muted">Example · modern country · 2:20</p>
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
          <ProudAi className="mt-1 max-w-sm" />
        </div>
      </section>

      {/* How it works */}
      <section className="py-10" aria-labelledby="how">
        <h2 id="how" className="font-display text-center text-3xl font-bold">
          How it works
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2">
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

      {/* Gifting */}
      <section className="py-10" aria-labelledby="gift">
        <h2 id="gift" className="font-display text-center text-3xl font-bold">
          Giving it is the fun&nbsp;part&nbsp;🎁
        </h2>
        <p className="mx-auto mt-2 max-w-md text-center text-muted">
          No wrapping paper, no shipping. Send them a link and watch them open it.
        </p>
        <div className="mt-6 grid items-center gap-6 sm:grid-cols-2">
          <ol className="space-y-4">
            {GIFT_STEPS.map((g, i) => (
              <li key={g.title} className="flex gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pink font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <p className="font-bold">{g.title}</p>
                  <p className="text-muted">{g.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <GiftMock />
        </div>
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
            <li>✅ A gift link they unwrap, with your note</li>
          </ul>
          <ProudAi className="mt-4" />
          <Link href="/create" className="btn-primary mt-5 w-full">
            Make my song
          </Link>
        </div>
        <div className="mx-auto mt-5 max-w-sm rounded-2xl border-2 border-dashed border-ink/40 px-4 py-3">
          <p className="font-semibold">🎟️ Songs for the whole family?</p>
          <p className="mt-1 text-sm">
            <strong>3 songs $69</strong> · <strong>5 songs $99</strong>
          </p>
          <p className="mt-1 text-xs text-muted">Pick a pack at checkout. Make the songs whenever you like.</p>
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

// We say it loud: the songs are made by AI. Shown under the hero button and in the price box.
function ProudAi({ className = "" }: { className?: string }) {
  return (
    <div className={`text-center ${className}`}>
      <p className="font-bold text-ink">Proudly made by AI. Zero musicians were harmed in the making of this song.</p>
      <p className="mt-1 text-xs text-muted">
        Not into AI? Totally fine. Go pay a human songwriter $200+. We&apos;ll be here when you want a laugh for $29.
      </p>
    </div>
  );
}
