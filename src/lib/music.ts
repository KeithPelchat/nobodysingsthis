import { mockMode, SECTION_MS, STYLES, type StyleKey } from "./config";
import type { Lyrics } from "./db";

const ENDPOINT = "https://api.elevenlabs.io/v1/music";
export const MUSIC_MODEL = process.env.ELEVENLABS_MUSIC_MODEL || "music_v2_5";

const VOCAL_WORDS = /vocal|sung|sing|rap\b|lyric|delivery/i;

type Chunk = {
  text: string;
  duration_ms: number;
  positive_styles: string[];
  negative_styles?: string[];
  context_adherence?: "low" | "medium" | "high";
};

/**
 * Build a music_v2 / music_v2_5 composition plan from locked lyrics.
 * Each chunk carries the full style so every section sounds like one song.
 */
export function buildCompositionPlan(lyrics: Lyrics, styleKey: StyleKey, voice: string) {
  const style = STYLES[styleKey];
  const voiceDesc = voice === "female" ? "female lead vocal" : "male lead vocal";
  const base = [...style.styles, voiceDesc, "clear, easy-to-understand vocals", "polished production"];
  const negative = [...style.negative];
  const chunk = (text: string, ms: number, extra: string[] = [], neg = negative): Chunk => ({
    text,
    duration_ms: ms,
    positive_styles: [...base, ...extra],
    negative_styles: neg,
    context_adherence: "high",
  });
  // Instrumental sections must not ask for vocals. A take (2026-12-02) sang made-up words over the
  // break because its styles still said "lead vocal". ElevenLabs' docs mark instrumental chunks with
  // "instrumental" in positive_styles and "vocals"/"lyrics" in negative_styles.
  const instrumental = (text: string, ms: number, extra: string[]): Chunk => ({
    text,
    duration_ms: ms,
    // Drop style phrases that describe the singer (e.g. hip-hop's "confident rap verses with a sung hook").
    positive_styles: [...style.styles.filter((s) => !VOCAL_WORDS.test(s)), "polished production", "instrumental", "no vocals", ...extra],
    negative_styles: [...new Set([...negative.filter((n) => n !== "a cappella"), "vocals", "lyrics", "singing", "rap", "spoken word"])],
    context_adherence: "high",
  });
  const sung = (label: string, lines: string[]) => [`[${label}]`, ...lines].join("\n");
  return {
    chunks: [
      instrumental("[Intro]\n{short instrumental intro}", SECTION_MS.intro, ["instrumental intro"]),
      chunk(sung("Verse 1", lyrics.verse1), SECTION_MS.verse),
      chunk(sung("Pre-Chorus", lyrics.preChorus), SECTION_MS.preChorus, ["building tension"]),
      chunk(sung("Chorus", lyrics.chorus), SECTION_MS.chorus, ["big catchy chorus"]),
      chunk(sung("Verse 2", lyrics.verse2), SECTION_MS.verse),
      chunk(sung("Pre-Chorus", lyrics.preChorus), SECTION_MS.preChorus, ["building tension"]),
      instrumental(`[${style.breakLabel}]\n{instrumental break}`, SECTION_MS.break, ["instrumental break"]),
      chunk(sung("Final Chorus", lyrics.chorus), SECTION_MS.finalChorus, ["final chorus with a key change", "biggest moment of the song"]),
      chunk(
        ["[Spoken Outro]", "{spoken, deadpan, music fading out}", ...lyrics.outro].join("\n"),
        SECTION_MS.outro,
        ["spoken word outro", "music fading out"],
        negative.filter((n) => n !== "spoken word"),
      ),
    ],
  };
}

export class MusicError extends Error {
  constructor(
    message: string,
    public status?: number,
    public retryable = true,
  ) {
    super(message);
  }
}

export type MusicResult = { audio: Buffer; contentType: string; durationMs: number; songId?: string };

/** One ElevenLabs call = one take. Throws MusicError on failure. */
export async function composeTake(lyrics: Lyrics, styleKey: StyleKey, voice: string): Promise<MusicResult> {
  const plan = buildCompositionPlan(lyrics, styleKey, voice);
  const durationMs = plan.chunks.reduce((s, c) => s + c.duration_ms, 0);

  if (mockMode()) return mockCompose(durationMs, lyrics);

  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new MusicError("ELEVENLABS_API_KEY is not set", undefined, false);

  const res = await fetch(`${ENDPOINT}?output_format=mp3_44100_192`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ model_id: MUSIC_MODEL, composition_plan: plan }),
    signal: AbortSignal.timeout(240_000),
  });
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, 500);
    // 4xx other than 408/429 usually means a bad plan; retrying the same plan won't help.
    const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
    throw new MusicError(`ElevenLabs ${res.status}: ${text}`, res.status, retryable);
  }
  const audio = Buffer.from(await res.arrayBuffer());
  if (audio.length < 10_000) throw new MusicError(`ElevenLabs returned a tiny file (${audio.length} bytes)`);
  return {
    audio,
    contentType: res.headers.get("content-type") || "audio/mpeg",
    durationMs,
    songId: res.headers.get("song-id") || res.headers.get("x-song-id") || undefined,
  };
}

// ---- mock (local tests only) ----
async function mockCompose(durationMs: number, lyrics: Lyrics): Promise<MusicResult> {
  // A recipient called "Failtest" makes every mock call fail (to test retries and alerts).
  const fail = process.env.MOCK_MUSIC_FAIL === "1" || /failtest/i.test(lyrics.title);
  await new Promise((r) => setTimeout(r, fail ? 50 : Number(process.env.MOCK_MUSIC_DELAY_MS || 1500)));
  if (fail) throw new MusicError("Mock ElevenLabs failure", 500, true);
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const audio = await readFile(path.join(process.cwd(), "public", "demos", "country.mp3"));
  return { audio, contentType: "audio/mpeg", durationMs };
}
