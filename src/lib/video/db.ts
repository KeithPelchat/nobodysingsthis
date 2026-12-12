import { db, isWellFormedToken, type Order } from "@/lib/db";
import type { VideoFormat } from "./config";

export type VideoStatus =
  | "checkout"
  | "paid" // paid, buyer is uploading photos
  | "analyzing" // Claude is looking at the photos
  | "storyboard" // waiting for the buyer to approve the photo order
  | "queued"
  | "rendering"
  | "held" // stopped for Keith's review (a flagged photo or word)
  | "delivered"
  | "failed"
  | "refunded";

export type VideoPhoto = {
  id: string; // short random id, also the file name
  path: string; // private blob path of the shrunk JPEG
  thumb: string; // private blob path of a small preview
  w: number;
  h: number;
  bytes: number;
  at: string;
  /** Set for a video clip: path is then a short, muted MP4 and thumb its first frame. */
  kind?: "clip";
  /** Clip only: seconds of video we kept (at most CLIP_MAX_SECONDS). */
  seconds?: number;
  /** Clip only: a 2x2 sheet of frames from the clip, for the safety check and Keith's review. */
  sheet?: string;
};

export const isClip = (p: VideoPhoto) => p.kind === "clip";

export type PhotoReview = {
  id: string;
  /** ok, or why it should not be used. Safety problems hold the order for Keith. */
  safety: "ok" | "sexual" | "minor_sexual" | "graphic_violence" | "hate" | "other_unsafe";
  quality: "ok" | "blurry" | "too_dark" | "not_a_photo" | "screenshot";
  /** Centre of the main subject, 0..1 from the top left. Never a face template. */
  focus: [number, number];
  /** A few plain words on what the photo shows, for matching to lines. */
  about: string;
};

export type VideoAnalysis = {
  reviews: PhotoReview[];
  /** Photo ids in the proposed order (one per slot). */
  order: string[];
  model: string;
  at: string;
};

export type Storyboard = { order: string[]; take: number; captions: boolean };

export type VideoOutput = { path: string; poster: string | null; bytes: number };

export type Video = {
  id: string;
  order_id: string;
  token: string;
  status: VideoStatus;
  created_at: Date;
  updated_at: Date;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  amount_cents: number | null;
  paid_at: Date | null;
  photos: VideoPhoto[];
  analysis: VideoAnalysis | null;
  storyboard: Storyboard | null;
  ad_optin: boolean;
  rights_ok_at: Date | null;
  approved_at: Date | null;
  render_attempts: number;
  rendering_since: Date | null;
  release_checks: boolean;
  held_reason: string | null;
  timing: Record<string, unknown> | null;
  outputs: Partial<Record<VideoFormat, VideoOutput>>;
  last_error: string | null;
  delivered_at: Date | null;
  buyer_emailed_at: Date | null;
  files_deleted_at: Date | null;
};

export async function getVideoByToken(token: string): Promise<Video | null> {
  if (!isWellFormedToken(token)) return null;
  const rows = await db()<Video[]>`SELECT * FROM videos WHERE token = ${token}`;
  return rows[0] ?? null;
}

export async function getVideoById(id: string): Promise<Video | null> {
  const rows = await db()<Video[]>`SELECT * FROM videos WHERE id = ${id}`;
  return rows[0] ?? null;
}

let tableReady = false;
/**
 * True once the videos table exists. Lets this code ship before the migration runs: until
 * then, song and gift pages, refunds, cleanup and the order log skip videos.
 */
export async function videosReady(): Promise<boolean> {
  if (tableReady) return true;
  const rows = await db()<{ ok: boolean }[]>`SELECT to_regclass('public.videos') IS NOT NULL AS ok`;
  tableReady = Boolean(rows[0]?.ok);
  return tableReady;
}

export async function getVideoForOrder(orderId: string): Promise<Video | null> {
  if (!(await videosReady())) return null;
  const rows = await db()<Video[]>`SELECT * FROM videos WHERE order_id = ${orderId}`;
  return rows[0] ?? null;
}

export async function getVideoWithOrder(token: string): Promise<{ video: Video; order: Order } | null> {
  const video = await getVideoByToken(token);
  if (!video) return null;
  const rows = await db()<Order[]>`SELECT * FROM orders WHERE id = ${video.order_id}`;
  return rows[0] ? { video, order: rows[0] } : null;
}

/** All blob paths a video owns: photos and clips, previews, rendered files and posters. */
export function videoBlobPaths(v: Video): string[] {
  const paths: string[] = [];
  for (const p of v.photos) {
    paths.push(p.path, p.thumb);
    if (p.sheet) paths.push(p.sheet);
  }
  for (const o of Object.values(v.outputs)) {
    if (!o) continue;
    paths.push(o.path);
    if (o.poster) paths.push(o.poster);
  }
  return paths;
}
