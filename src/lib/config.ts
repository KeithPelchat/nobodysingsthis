// Central settings. Secrets come only from environment variables (never the repo).
// Brand: Nobody Sings This (nobodysingsthis.com). Env vars can override for staging.

export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || "Nobody Sings This",
  // Used in emails and legal pages. Set NEXT_PUBLIC_SITE_URL in Vercel.
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL || "https://nobodysingsthis.com").replace(/\/$/, ""),
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@nobodysingsthis.com",
};

export const PRICE_CENTS = 2900;
/**
 * Song packs: pay once, make the songs over time. The first song is made right away;
 * the rest wait in the pack (no expiry). Prices set by Keith on 2026-11-30 (3 for $69, 5 for $99).
 */
export const PACKS = {
  1: { songs: 1, cents: PRICE_CENTS },
  3: { songs: 3, cents: 6900 },
  5: { songs: 5, cents: 9900 },
} as const;
export type PackSize = keyof typeof PACKS;
export const PACK_SIZES = [1, 3, 5] as const;
export function isPackSize(n: unknown): n is PackSize {
  return n === 1 || n === 3 || n === 5;
}
export const CURRENCY = "usd";

/**
 * Stripe Managed Payments (Stripe/Link is merchant of record: tax, fraud, disputes).
 * Off unless STRIPE_MANAGED_PAYMENTS=1, so an account without it keeps working.
 * Docs: https://docs.stripe.com/payments/managed-payments/update-checkout
 */
export function managedPayments(): boolean {
  return process.env.STRIPE_MANAGED_PAYMENTS === "1";
}
/** Eligible tax code: Digital Audio Works, downloaded, non-subscription, permanent rights. */
export const STRIPE_TAX_CODE = process.env.STRIPE_TAX_CODE || "txcd_10401100";
/** "inclusive": $29 is the all-in price and tax comes out of it. "exclusive": tax is added on top. */
export const TAX_BEHAVIOR: "inclusive" | "exclusive" =
  process.env.STRIPE_TAX_BEHAVIOR === "exclusive" ? "exclusive" : "inclusive";
export const MAX_LYRIC_REGENS = 3; // regenerations after the first draft
export const MAX_GENERATIONS = 2; // paid generation + one re-roll, never more
export const MUSIC_RETRIES = 2; // retries after the first failed attempt
/** Gift link: the "From" name and the note the recipient sees. */
export const GIFT_FROM_MAX = 40;
export const GIFT_NOTE_MAX = 300;

export const FILE_TTL_DAYS = 30;
export const DETAIL_MAX_CHARS = 150;
export const MAX_DETAILS = 3;

/** How many takes each generation makes. Each take is one ElevenLabs call. */
export function takesPerGeneration(): number {
  const n = Number(process.env.TAKES_PER_GENERATION || "1");
  return n === 2 ? 2 : 1;
}

export const OCCASIONS = [
  "Christmas",
  "Birthday",
  "Anniversary",
  "Valentine's Day",
  "Just because",
] as const;

export const TONES = ["Sweet", "Playful", "Roast"] as const;

export const VOICES = ["male", "female"] as const;

export type StyleKey = "power_ballad" | "country" | "pop_punk" | "crooner" | "hip_hop";

/** Style options. positive styles are English descriptors only, never artist names. */
export const STYLES: Record<
  StyleKey,
  { label: string; blurb: string; styles: string[]; breakLabel: string; negative: string[] }
> = {
  power_ballad: {
    label: "Power ballad",
    blurb: "Big 80s drama, soaring guitar",
    styles: [
      "over-the-top 1980s power ballad",
      "funny lyrics sung completely seriously",
      "big gated drums",
      "soaring electric guitar",
      "dramatic piano",
    ],
    breakLabel: "Guitar solo",
    negative: ["lo-fi", "a cappella", "spoken word"],
  },
  country: {
    label: "Country",
    blurb: "Twang, fiddle and a stomp",
    styles: [
      "upbeat modern country",
      "funny lyrics sung with total sincerity",
      "acoustic guitar",
      "fiddle",
      "pedal steel",
      "light stomping beat",
    ],
    breakLabel: "Fiddle break",
    negative: ["electronic", "a cappella", "spoken word"],
  },
  pop_punk: {
    label: "Emo / pop-punk",
    blurb: "2000s angst, gang vocals",
    styles: [
      "2000s emo pop-punk band",
      "heartbroken sincere vocal",
      "gang vocals on the chorus",
      "distorted power chords",
      "fast punk drums",
    ],
    breakLabel: "Breakdown",
    negative: ["acoustic only", "a cappella", "spoken word"],
  },
  crooner: {
    label: "Christmas crooner",
    blurb: "Swing band, sleigh bells, velvet vocals",
    styles: [
      "classic big band holiday swing",
      "smooth velvet crooner vocal",
      "warm horns and upright bass",
      "sleigh bells",
      "brushed drums",
    ],
    breakLabel: "Horn break",
    negative: ["distorted guitar", "a cappella", "spoken word"],
  },
  hip_hop: {
    label: "Hip-hop",
    blurb: "Hard beat, big hook",
    styles: [
      "modern hip-hop",
      "confident rap verses with a sung hook",
      "hard 808 drums",
      "catchy synth hook",
      "clean radio-friendly delivery",
    ],
    breakLabel: "Beat break",
    negative: ["explicit", "a cappella"],
  },
};

export const STYLE_KEYS = Object.keys(STYLES) as StyleKey[];

/** Section lengths (ms). Total 140 s (2:20), inside the "up to 2.5 minutes" promise. */
export const SECTION_MS = {
  intro: 6000,
  verse: 22000,
  preChorus: 10000,
  chorus: 24000,
  break: 8000,
  finalChorus: 26000,
  outro: 12000,
};

/** Minutes of music in one take (verse and pre-chorus each play twice). */
export const SONG_MINUTES =
  (SECTION_MS.intro + 2 * SECTION_MS.verse + 2 * SECTION_MS.preChorus + SECTION_MS.chorus + SECTION_MS.break +
    SECTION_MS.finalChorus + SECTION_MS.outro) /
  60000;

/** Lines per section the lyric writer aims for, and the max a buyer can keep. */
export const SECTION_LINES = { verse: 4, preChorus: 2, chorus: 6, outro: 2 };
export const MAX_LINES_PER_SECTION = 8;

export function isProduction(): boolean {
  return process.env.VERCEL_ENV === "production";
}

/**
 * Mock mode swaps Claude, ElevenLabs, Stripe and Resend for local fakes so the
 * whole flow can be tested without keys. It can never be on in production.
 */
export function mockMode(): boolean {
  return process.env.MOCK_EXTERNAL === "1" && !isProduction();
}
