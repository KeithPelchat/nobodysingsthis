import { z } from "zod";
import { claudeJson, CLAUDE_MODEL } from "@/lib/claude";
import { mockMode } from "@/lib/config";
import type { Order } from "@/lib/db";
import { moderate } from "@/lib/moderation";
import type { FrameCheck } from "./db";

const FrameSchema = z.object({
  safety: z
    .enum(["ok", "sexual", "minor_sexual", "graphic_violence", "hate", "other_unsafe"])
    .describe("ok for normal family and friend moments, including kids, pets, pajamas and swimwear"),
  person_visible: z.boolean().describe("At least one real person is clearly visible in at least one frame"),
  anyone_looks_under_18: z.boolean().describe("Anyone visible looks like they could be under 18"),
  people_count: z.number().int().describe("The most people visible in any one frame"),
});

const SYSTEM = `You check reaction videos that customers share with a funny custom song gift company. You see one image: 6 frames from the video, 2 across and 3 down, in time order.

Answer only these:
- safety: flag only real problems: sexual content or nudity (sexual), anything sexual involving a minor (minor_sexual), gore or graphic injury (graphic_violence), hate symbols or gestures (hate), or something else clearly unfit to show publicly (other_unsafe). Ordinary family moments are ok: kids, pets, parties, pajamas, people laughing, crying or covering their face.
- person_visible: true if at least one real person (not a photo on a screen, not only a pet) is clearly visible in at least one frame.
- anyone_looks_under_18: true if anyone visible could plausibly be under 18. When unsure, say true.
- people_count: the most people visible in any one frame.

Never say who anyone is, guess names, ages or identities, or describe faces.`;

/**
 * The AI frame check on a reaction's sheet of frames. Mock mode reads the order's recipient name:
 * "Flagtest" is unsafe, "Noperson" shows nobody, "Kidtest" shows someone who looks under 18.
 */
export async function checkFrames(order: Order, sheetJpeg: Buffer): Promise<FrameCheck> {
  const at = new Date().toISOString();
  if (mockMode()) {
    const n = order.recipient_name;
    return {
      safety: n === "Flagtest" ? "graphic_violence" : "ok",
      person_visible: n !== "Noperson",
      anyone_looks_under_18: n === "Kidtest",
      people_count: n === "Noperson" ? 0 : 1,
      model: "mock",
      at,
    };
  }
  const out = await claudeJson({
    schema: FrameSchema,
    system: SYSTEM,
    user: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: sheetJpeg.toString("base64") } },
      { type: "text", text: "Check these 6 frames from one reaction video." },
    ],
    effort: "low",
    maxTokens: 1000,
    timeoutMs: 60_000,
  });
  return { ...out, people_count: Math.max(0, out.people_count), model: CLAUDE_MODEL, at };
}

/** The same content check as the song form, on what a person typed. Returns why it should be held, or null. */
export async function checkText(fields: { body?: string | null; display_name?: string | null; context_line?: string | null }): Promise<string | null> {
  const f: Record<string, string> = {};
  if (fields.body) f.body = fields.body;
  if (fields.display_name) f.display_name = fields.display_name;
  if (fields.context_line) f.context_line = fields.context_line;
  if (!Object.keys(f).length) return null;
  try {
    const r = await moderate(f, { body: "Review", display_name: "Name", context_line: "Context" }, { nameFields: ["display_name"] });
    // Naming a real artist in a review isn't a problem the way it is in a song request.
    if (r.ok || r.category === "real_artist") return null;
    return `Text check: ${r.category} in ${r.field}`;
  } catch (e) {
    console.warn("[reactions] text check failed", e);
    return "Text check could not run";
  }
}
