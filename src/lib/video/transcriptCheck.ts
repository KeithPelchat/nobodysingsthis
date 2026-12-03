import { SEXUAL, SLURS } from "@/lib/blocklists";
import { findTerms } from "@/lib/moderation";
import type { Lyrics } from "@/lib/db";

/** Swear words that are fine in the word lists for buyers' details but not sung out of nowhere. */
const PROFANITY = ["shit", "shitty", "bullshit", "bitch", "bitches", "asshole", "bastard", "cunt", "goddamn"];

export type TranscriptFlag = { term: string; at: number; heard: string };

/**
 * Words the take seems to sing that are not in the lyrics: slurs, sexual words and strong
 * swearing. The transcript comes from overlapping 4-second windows, so a word that is really
 * sung shows up in several overlapping windows; a word heard in only one window at that
 * moment is ignored. Any hit holds the video for a person to listen to. A machine transcript of singing is often wrong (a made-up
 * ad-lib can read as a slur), so this never blocks on its own, it only asks for review.
 */
export function checkTranscript(windows: { t0: number; t1: number; text: string }[], lyrics: Lyrics): TranscriptFlag[] {
  const terms = [...SLURS, ...SEXUAL, ...PROFANITY];
  const lyricText = [lyrics.title, ...lyrics.verse1, ...lyrics.preChorus, ...lyrics.chorus, ...lyrics.verse2, ...lyrics.outro].join(" \n ");
  const allowed = new Set(findTerms(lyricText, terms));
  const hits = new Map<string, { t0: number; text: string }[]>();
  for (const w of windows) {
    for (const term of findTerms(w.text, terms)) {
      if (allowed.has(term)) continue;
      hits.set(term, [...(hits.get(term) ?? []), { t0: w.t0, text: w.text }]);
    }
  }
  const flags: TranscriptFlag[] = [];
  for (const [term, list] of hits) {
    // Two windows that overlap in time (starts at most 4 s apart) both heard it.
    const i = list.findIndex((h, k) => k + 1 < list.length && list[k + 1].t0 - h.t0 <= 4);
    if (i >= 0) flags.push({ term, at: Math.round(list[i].t0), heard: list[i].text.slice(0, 160) });
  }
  return flags.sort((a, b) => a.at - b.at);
}
