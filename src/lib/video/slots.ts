import type { Lyrics } from "@/lib/db";
import { SECTION_MS } from "@/lib/config";

/**
 * The song as a list of "beats" in performance order: the intro, every sung line, the
 * instrumental break and the spoken outro lines. A photo covers one or more consecutive
 * beats (or part of a long one), so every cut lands where a line starts.
 * Used by the storyboard page (browser) and by the render job (server), so keep it pure.
 */
export type SectionKey = "intro" | "verse1" | "pre1" | "chorus1" | "verse2" | "pre2" | "break" | "chorus2" | "outro";

export type Beat = { kind: "intro" | "line" | "break"; section: SectionKey; text?: string; spoken?: boolean };

export type Unit = { beat: number; part: number; parts: number };

export type Slot = { units: Unit[] };

/** Planned section times in seconds, from the composition plan sent to ElevenLabs. */
export function sectionPlan(): Record<SectionKey, [number, number]> {
  const order: [SectionKey, number][] = [
    ["intro", SECTION_MS.intro],
    ["verse1", SECTION_MS.verse],
    ["pre1", SECTION_MS.preChorus],
    ["chorus1", SECTION_MS.chorus],
    ["verse2", SECTION_MS.verse],
    ["pre2", SECTION_MS.preChorus],
    ["break", SECTION_MS.break],
    ["chorus2", SECTION_MS.finalChorus],
    ["outro", SECTION_MS.outro],
  ];
  const plan = {} as Record<SectionKey, [number, number]>;
  let t = 0;
  for (const [k, ms] of order) {
    plan[k] = [t, t + ms / 1000];
    t += ms / 1000;
  }
  return plan;
}

export function songBeats(l: Lyrics): Beat[] {
  const lines = (section: SectionKey, ls: string[], spoken = false): Beat[] =>
    ls.filter((t) => t.trim()).map((text) => ({ kind: "line", section, text: text.trim(), ...(spoken ? { spoken } : {}) }));
  return [
    { kind: "intro", section: "intro" },
    ...lines("verse1", l.verse1),
    ...lines("pre1", l.preChorus),
    ...lines("chorus1", l.chorus),
    ...lines("verse2", l.verse2),
    ...lines("pre2", l.preChorus),
    { kind: "break", section: "break" },
    ...lines("chorus2", l.chorus),
    ...lines("outro", l.outro, true),
  ];
}

/** Expected seconds for each beat: its section's planned length shared by its lines. */
function beatSeconds(beats: Beat[]): number[] {
  const plan = sectionPlan();
  const count: Partial<Record<SectionKey, number>> = {};
  for (const b of beats) count[b.section] = (count[b.section] ?? 0) + 1;
  return beats.map((b) => {
    const [s, e] = plan[b.section];
    return (e - s) / (count[b.section] ?? 1);
  });
}

/**
 * Split the song into n photo slots of about equal length. Long beats are split in
 * parts when there are more photos than beats.
 */
export function planSlots(beats: Beat[], n: number): Slot[] {
  if (n < 1 || !beats.length) return [];
  const secs = beatSeconds(beats);
  const parts = beats.map(() => 1);
  let units = beats.length;
  while (units < n) {
    let best = 0;
    for (let i = 1; i < beats.length; i++) if (secs[i] / parts[i] > secs[best] / parts[best]) best = i;
    parts[best]++;
    units++;
  }
  const all: (Unit & { dur: number })[] = [];
  beats.forEach((_, i) => {
    for (let p = 0; p < parts[i]; p++) all.push({ beat: i, part: p, parts: parts[i], dur: secs[i] / parts[i] });
  });
  const total = all.reduce((a, u) => a + u.dur, 0);
  const cum: number[] = [0];
  for (const u of all) cum.push(cum[cum.length - 1] + u.dur);
  // Cut k goes at the unit boundary nearest k/n of the way through.
  const cuts: number[] = [0];
  for (let k = 1; k < n; k++) {
    const target = (total * k) / n;
    const lo = cuts[k - 1] + 1;
    const hi = all.length - (n - k);
    let j = lo;
    for (let x = lo; x <= hi; x++) if (Math.abs(cum[x] - target) < Math.abs(cum[j] - target)) j = x;
    cuts.push(j);
  }
  cuts.push(all.length);
  const slots: Slot[] = [];
  for (let k = 0; k < n; k++) {
    slots.push({ units: all.slice(cuts[k], cuts[k + 1]).map(({ beat, part, parts }) => ({ beat, part, parts })) });
  }
  return slots;
}

/** What the storyboard shows for a slot: its lyric lines, or the instrumental part's name. */
export function slotLabel(beats: Beat[], slot: Slot, breakLabel: string): { lines: string[]; note: string | null } {
  const seen = new Set<number>();
  const lines: string[] = [];
  let note: string | null = null;
  for (const u of slot.units) {
    if (seen.has(u.beat)) continue;
    seen.add(u.beat);
    const b = beats[u.beat];
    if (b.kind === "line") lines.push(b.spoken ? `“${b.text}”` : b.text!);
    else if (!lines.length) note = b.kind === "intro" ? "Intro" : breakLabel;
  }
  const first = slot.units[0];
  if (lines.length && first.part > 0) note = "…continued";
  return { lines, note };
}
