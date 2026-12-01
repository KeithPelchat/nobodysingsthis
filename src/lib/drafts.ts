import type { Lyrics, Order } from "./db";
import { writeLyrics, type SongBrief } from "./lyrics";
import { moderate } from "./moderation";
import { FIELD_LABELS } from "./orderForm";
import { MAX_LYRIC_REGENS, STYLES, type StyleKey } from "./config";

export function lyricsFields(l: Lyrics): Record<string, string> {
  return {
    title: l.title,
    verse1: l.verse1.join("\n"),
    preChorus: l.preChorus.join("\n"),
    chorus: l.chorus.join("\n"),
    verse2: l.verse2.join("\n"),
    outro: l.outro.join("\n"),
  };
}

/** Write lyrics and run them through the content filter; one silent retry if blocked. */
export async function writeCheckedLyrics(brief: SongBrief, previous?: Lyrics): Promise<Lyrics | null> {
  for (let i = 0; i < 2; i++) {
    const lyrics = await writeLyrics(brief, previous);
    const check = await moderate(lyricsFields(lyrics), FIELD_LABELS);
    if (check.ok) return lyrics;
    console.warn("Generated lyrics blocked", check.category);
  }
  return null;
}

export function briefFromOrder(o: Order): SongBrief {
  return {
    recipientName: o.recipient_name,
    relationship: o.relationship,
    occasion: o.occasion,
    tone: o.tone,
    style: o.style as StyleKey,
    voice: o.voice,
    details: o.details,
  };
}

/** What the browser may see about a draft. */
export function publicDraft(o: Order) {
  return {
    token: o.token,
    status: o.status,
    lyrics: o.lyrics,
    breakLabel: STYLES[o.style as StyleKey]?.breakLabel ?? "Instrumental break",
    regensLeft: Math.max(0, MAX_LYRIC_REGENS - o.lyrics_regens),
    versions: Math.max(1, o.lyrics_versions?.length ?? 0),
    version: o.lyrics_versions?.length ? o.lyrics_version : 0,
    recipientName: o.recipient_name,
    style: o.style,
    voice: o.voice,
  };
}
