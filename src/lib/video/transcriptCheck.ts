import { SEXUAL, SLURS } from "@/lib/blocklists";
import { findTerms } from "@/lib/moderation";
import type { Lyrics } from "@/lib/db";

/** Swear words that are fine in the word lists for buyers' details but not sung out of nowhere. */
const PROFANITY = ["shit", "shitty", "bullshit", "bitch", "bitches", "asshole", "bastard", "cunt", "goddamn"];

export type TranscriptFlag = { term: string; at: number; heard: string };

/**
 * Words the take seems to sing that are not in the lyrics: slurs, sexual words and strong
 * swearing. The transcript comes from overlapping 4-second windows, so a word that is really
 * sung shows up in several windows; one stray window is ignored. Any hit holds the video
 * for a person to listen to. A machine transcript of singing is often wrong (a made-up
 * ad-lib can read as a slur), so this never blocks on its own, it only asks for review.
 */
export function checkTranscript(windows: { t0: number; t1: number; text: string }[], lyrics: Lyrics): TranscriptFlag[] {
  const terms = [...SLURS, ...SEXUAL, ...PROFANITY];
  const lyricText = [lyrics.title, ...lyrics.verse1, ...lyrics.preChorus, ...lyrics.chorus, ...lyrics.verse2, ...lyrics.outro].join(" \n ");
  const allowed = new Set(findTerms(lyricText, terms));
  const hits = new Map<string, { count: number; at: number; heard: string }>();
  for (const w of windows) {
    for (const term of findTerms(w.text, terms)) {
      if (allowed.has(term)) continue;
      const h = hits.get(term);
      if (h) h.count++;
      else hits.set(term, { count: 1, at: w.t0, heard: w.text });
    }
  }
  return [...hits.entries()]
    .filter(([, h]) => h.count >= 2)
    .map(([term, h]) => ({ term, at: Math.round(h.at), heard: h.heard.slice(0, 160) }));
}
