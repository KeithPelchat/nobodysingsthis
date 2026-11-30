import type { Lyrics } from "@/lib/db";

/** Read-only lyrics in performance order (pre-chorus and chorus repeat). */
export default function LyricsSheet({ lyrics, breakLabel }: { lyrics: Lyrics; breakLabel: string }) {
  const parts: { label: string; lines: string[]; spoken?: boolean }[] = [
    { label: "Verse 1", lines: lyrics.verse1 },
    { label: "Pre-chorus", lines: lyrics.preChorus },
    { label: "Chorus", lines: lyrics.chorus },
    { label: "Verse 2", lines: lyrics.verse2 },
    { label: "Pre-chorus", lines: lyrics.preChorus },
    { label: breakLabel, lines: [] },
    { label: "Chorus", lines: lyrics.chorus },
    { label: "Spoken outro", lines: lyrics.outro, spoken: true },
  ];
  return (
    <div className="space-y-4 leading-relaxed">
      {parts.map((p, i) =>
        p.lines.length ? (
          <div key={i}>
            <p className="text-xs font-bold uppercase tracking-wide text-muted">{p.label}</p>
            <p className={`whitespace-pre-line ${p.spoken ? "italic" : ""}`}>{p.lines.join("\n")}</p>
          </div>
        ) : (
          <p key={i} className="text-sm italic text-muted">
            ({p.label})
          </p>
        ),
      )}
    </div>
  );
}
