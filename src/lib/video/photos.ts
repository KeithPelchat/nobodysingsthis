import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { claudeJson, CLAUDE_MODEL } from "@/lib/claude";
import type { Order } from "@/lib/db";
import { mockMode, STYLES, type StyleKey } from "@/lib/config";
import { readFileBuffer, saveFile } from "@/lib/storage";
import { PHOTO_SERVER_MIN_SHORT_SIDE, PHOTO_UPLOAD_LONG_SIDE } from "./config";
import type { PhotoReview, Video, VideoAnalysis, VideoPhoto } from "./db";
import { planSlots, slotLabel, songBeats } from "./slots";

export class PhotoRejected extends Error {}

/**
 * Check and store one uploaded photo. The browser already shrank it to a JPEG; we decode it
 * again here (so only real images are kept), apply the EXIF rotation, drop all metadata
 * (GPS included), and save a full-size JPEG plus a small preview.
 */
export async function storePhoto(videoId: string, body: Buffer): Promise<VideoPhoto> {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(body, { failOn: "error", limitInputPixels: 50_000_000 }).metadata();
  } catch {
    throw new PhotoRejected("That file isn't a photo we can read. Try a JPG or PNG.");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
    throw new PhotoRejected("Please use JPG, PNG or WebP photos.");
  }
  const rotated = (meta.orientation ?? 1) >= 5;
  const w = (rotated ? meta.height : meta.width) ?? 0;
  const h = (rotated ? meta.width : meta.height) ?? 0;
  if (Math.min(w, h) < PHOTO_SERVER_MIN_SHORT_SIDE) {
    throw new PhotoRejected("That photo is too small. Use photos at least 1,000 pixels on the short side.");
  }
  const full = await sharp(body)
    .rotate()
    .resize({ width: PHOTO_UPLOAD_LONG_SIDE, height: PHOTO_UPLOAD_LONG_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const thumb = await sharp(full.data).resize({ width: 768, height: 768, fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
  const id = randomBytes(6).toString("hex");
  const path = await saveFile(`videos/${videoId}/photos/${id}.jpg`, full.data, "image/jpeg");
  const thumbPath = await saveFile(`videos/${videoId}/thumbs/${id}.jpg`, thumb, "image/jpeg");
  return {
    id,
    path,
    thumb: thumbPath,
    w: full.info.width,
    h: full.info.height,
    bytes: full.data.length,
    at: new Date().toISOString(),
  };
}

const ReviewSchema = z.object({
  photos: z.array(
    z.object({
      label: z.string().describe("The photo's label, for example P3"),
      safety: z
        .enum(["ok", "sexual", "minor_sexual", "graphic_violence", "hate", "other_unsafe"])
        .describe("ok for normal family, pet and friend photos, including kids and swimwear at a beach or pool"),
      quality: z.enum(["ok", "blurry", "too_dark", "not_a_photo", "screenshot"]),
      focus_x: z.number().describe("Centre of the main subject, 0 = left edge, 1 = right edge"),
      focus_y: z.number().describe("Centre of the main subject, 0 = top edge, 1 = bottom edge"),
      about: z.string().describe("At most 8 plain words on what the photo shows"),
    }),
  ),
  order: z.array(z.string()).describe("Photo labels, one per slot, in slot order; every usable photo exactly once"),
});

const SYSTEM = `You help make a photo slideshow video for a funny custom song. The buyer uploaded photos (and maybe a few short video clips) of the person or pet the song is about.

For each photo:
- safety: flag only real problems: sexual content or nudity (sexual), anything sexual involving a minor (minor_sexual), gore or graphic injury (graphic_violence), hate symbols (hate), or something else clearly unfit (other_unsafe). Ordinary photos of kids, pets, parties, swimwear at the beach, costumes and silly faces are ok.
- quality: flag photos that are very blurry, too dark to see, not a photo (a meme or text graphic), or a screenshot.
- focus: the centre of the main subject (a face or the pet), so we can frame and zoom on it. Give only the point, never describe faces in detail or say who a person is.
- about: a few words on what the photo shows.

Some items are short video clips (their label says so). For a clip you see one image with 4 frames from it, tiled 2x2. Judge safety on all 4 frames together, and judge quality on how the clip looks; a clip is never "not_a_photo" or "screenshot" just for being a video. For a clip, give focus 0.5, 0.5 (it moves, so we keep it centred), and say what happens in the clip under about, for example "dog catches a frisbee".

Then put the usable photos and clips in an order for the slots. Each slot plays during the lyric lines shown. Match photos to lines where it fits (a beach photo on a beach line, a puppy photo early, a sweet photo on the tender lines), and otherwise keep a natural story order. Put a clear, happy photo of the subject first. Leave out photos you flagged for safety. If there are more slots than usable photos, still list each usable photo once.`;

/** Ask Claude to check the photos and propose an order. Mock mode returns upload order. */
export async function reviewPhotos(order: Order, video: Video): Promise<VideoAnalysis> {
  const photos = video.photos;
  const labels = photos.map((_, i) => `P${i + 1}`);
  if (mockMode() || !order.lyrics) {
    return {
      // A recipient named "Flagtest" makes the first photo look unsafe (tests the hold path).
      reviews: photos.map((p, i) => ({
        id: p.id,
        safety: order.recipient_name === "Flagtest" && i === 0 ? "graphic_violence" : "ok",
        quality: i === 1 ? "blurry" : "ok",
        focus: [0.5, 0.45],
        about: "photo",
      })),
      order: photos.filter((_, i) => !(order.recipient_name === "Flagtest" && i === 0)).map((p) => p.id),
      model: "mock",
      at: new Date().toISOString(),
    };
  }
  const beats = songBeats(order.lyrics);
  const breakLabel = STYLES[order.style as StyleKey]?.breakLabel ?? "Instrumental break";
  const slots = planSlots(beats, photos.length);
  const slotText = slots
    .map((s, i) => {
      const l = slotLabel(beats, s, breakLabel);
      return `Slot ${i + 1}: ${l.lines.length ? l.lines.join(" / ") : `(${l.note})`}`;
    })
    .join("\n");

  const content: Parameters<typeof claudeJson>[0]["user"] = [];
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    const buf = await readFileBuffer(p.kind === "clip" && p.sheet ? p.sheet : p.thumb);
    if (!buf) throw new Error(`Missing preview for photo ${p.id}`);
    content.push({ type: "text", text: p.kind === "clip" ? `${labels[i]} (video clip, ${Math.round(p.seconds ?? 0)} s: 4 frames from it)` : labels[i] });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: buf.toString("base64") } });
  }
  content.push({
    type: "text",
    text: `The song "${order.lyrics.title}" is for ${order.recipient_name} (${order.relationship}, ${order.occasion}).
There are ${photos.length} photos (${labels.join(", ")}) and ${slots.length} slots:
${slotText}`,
  });

  const out = await claudeJson({ schema: ReviewSchema, system: SYSTEM, user: content, effort: "low", maxTokens: 6000, timeoutMs: 120_000 });

  const byLabel = new Map(out.photos.map((p) => [p.label.trim().toUpperCase(), p]));
  const clamp = (n: number) => Math.min(0.95, Math.max(0.05, Number.isFinite(n) ? n : 0.5));
  const reviews: PhotoReview[] = photos.map((p, i) => {
    const r = byLabel.get(labels[i]);
    // A clip moves, so its framing stays centred.
    const quality = p.kind === "clip" && (r?.quality === "not_a_photo" || r?.quality === "screenshot") ? "ok" : r?.quality;
    return r
      ? { id: p.id, safety: r.safety, quality: quality ?? "ok", focus: p.kind === "clip" ? [0.5, 0.5] : [clamp(r.focus_x), clamp(r.focus_y)], about: r.about.slice(0, 80) }
      : { id: p.id, safety: "ok", quality: "ok", focus: [0.5, 0.45], about: "" };
  });
  return { reviews, order: normalizeOrder(out.order, labels, photos, reviews), model: CLAUDE_MODEL, at: new Date().toISOString() };
}

/** Claude's order as photo ids: each photo once, unsafe ones left out, anything missing added at the end. */
function normalizeOrder(order: string[], labels: string[], photos: VideoPhoto[], reviews: PhotoReview[]): string[] {
  const unsafe = new Set(reviews.filter((r) => r.safety !== "ok").map((r) => r.id));
  const out: string[] = [];
  for (const l of order) {
    const i = labels.indexOf(l.trim().toUpperCase());
    if (i < 0) continue;
    const id = photos[i].id;
    if (!out.includes(id) && !unsafe.has(id)) out.push(id);
  }
  for (const p of photos) if (!out.includes(p.id) && !unsafe.has(p.id)) out.push(p.id);
  return out;
}
