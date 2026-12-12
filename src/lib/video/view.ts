import type { Order } from "@/lib/db";
import { BRAND, STYLES, type StyleKey } from "@/lib/config";
import { isExpired } from "@/lib/songView";
import { blobStorageEnabled } from "@/lib/storage";
import { CLIP_MAX, CLIP_MAX_BYTES, CLIP_MAX_SECONDS, clipsEnabled, PHOTO_MAX, PHOTO_MIN, VIDEO_FORMATS, type VideoFormat } from "./config";
import type { Video } from "./db";

/** What the buyer's video page may show. Never includes storage paths or safety details. */
export type VideoView = {
  status:
    | "waiting_payment"
    | "upload"
    | "analyzing"
    | "storyboard"
    | "making"
    | "review"
    | "delivered"
    | "failed"
    | "refunded"
    | "expired";
  recipientName: string;
  title: string | null;
  songUrl: string;
  lyrics: Order["lyrics"];
  breakLabel: string;
  /** Photos and clips. A clip's url is its first frame; seconds is how long it plays (at most 10). */
  photos: { id: string; url: string; warn: string | null; clip: boolean; seconds: number | null }[];
  /** Video clip uploads, when switched on: how many, how big, and where the browser sends them. */
  clips: { max: number; maxBytes: number; maxSeconds: number; upload: "blob" | "local"; prefix: string } | null;
  min: number;
  max: number;
  /** Proposed or approved photo order (ids). */
  order: string[];
  takes: { n: number; label: string }[];
  take: number;
  captions: boolean;
  adOptIn: boolean;
  rightsOk: boolean;
  outputs: { format: VideoFormat; url: string; downloadUrl: string; posterUrl: string | null; mb: number }[];
  expiresAt: string | null;
};

const WARN: Record<string, string> = {
  blurry: "Looks blurry",
  too_dark: "Looks dark",
  not_a_photo: "Doesn't look like a photo",
  screenshot: "Looks like a screenshot",
};

export function videoView(v: Video, o: Order): VideoView {
  const expired = isExpired(o);
  let status: VideoView["status"];
  if (v.status === "refunded") status = "refunded";
  else if (expired) status = "expired";
  else if (v.status === "checkout") status = "waiting_payment";
  else if (v.status === "paid") status = "upload";
  else if (v.status === "queued" || v.status === "rendering") status = "making";
  else if (v.status === "held") status = "review";
  else status = v.status;

  const reviews = new Map((v.analysis?.reviews ?? []).map((r) => [r.id, r]));
  const base = `${BRAND.siteUrl}/api/video/${v.token}`;
  const showFiles = status === "delivered";
  return {
    status,
    recipientName: o.recipient_name,
    title: o.lyrics?.title ?? null,
    songUrl: `${BRAND.siteUrl}/song/${o.token}`,
    lyrics: o.lyrics,
    breakLabel: STYLES[o.style as StyleKey]?.breakLabel ?? "Instrumental break",
    photos: expired
      ? []
      : v.photos
          .filter((p) => (reviews.get(p.id)?.safety ?? "ok") === "ok")
          .map((p) => {
            const q = reviews.get(p.id)?.quality;
            return {
              id: p.id,
              url: `${base}/photos/${p.id}`,
              warn: q && q !== "ok" ? (WARN[q] ?? null) : null,
              clip: p.kind === "clip",
              seconds: p.kind === "clip" ? (p.seconds ?? null) : null,
            };
          }),
    clips: clipsEnabled()
      ? { max: CLIP_MAX, maxBytes: CLIP_MAX_BYTES, maxSeconds: CLIP_MAX_SECONDS, upload: blobStorageEnabled() ? "blob" : "local", prefix: `videos/${v.id}/uploads/` }
      : null,
    min: PHOTO_MIN,
    max: PHOTO_MAX,
    order: v.storyboard?.order ?? v.analysis?.order ?? v.photos.map((p) => p.id),
    takes: o.takes.map((t, n) => ({ n, label: t.round === 1 ? `Take ${n + 1}` : `Re-roll take ${n + 1}` })),
    take: v.storyboard?.take ?? o.gift_take ?? 0,
    captions: v.storyboard?.captions ?? true,
    adOptIn: v.ad_optin,
    rightsOk: Boolean(v.rights_ok_at),
    outputs: showFiles
      ? VIDEO_FORMATS.filter((f) => v.outputs[f]).map((f) => ({
          format: f,
          url: `${base}/file/${f}`,
          downloadUrl: `${base}/file/${f}?download=1`,
          posterUrl: v.outputs[f]!.poster ? `${base}/poster/${f}` : null,
          mb: Math.round((v.outputs[f]!.bytes / 1_000_000) * 10) / 10,
        }))
      : [],
    expiresAt: o.expires_at ? o.expires_at.toISOString() : null,
  };
}
