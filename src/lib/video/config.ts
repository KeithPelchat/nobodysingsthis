/** Photo video add-on settings. Off unless VIDEO_ADDON=1, so it can ship dark. */

export const VIDEO_PRICE_CENTS = 2900;

export function videoAddonEnabled(): boolean {
  return process.env.VIDEO_ADDON === "1";
}

/**
 * Stripe tax code for the video: "Digital Audio Visual Works - downloaded - non subscription -
 * with permanent rights", which is on Stripe's Managed Payments eligible list.
 */
export const VIDEO_STRIPE_TAX_CODE = process.env.VIDEO_STRIPE_TAX_CODE || "txcd_10402100";

export const PHOTO_MIN = 8;
export const PHOTO_MAX = 30;
/** The original file the buyer picks (checked in the browser before it is shrunk). */
export const PHOTO_ORIGINAL_MAX_BYTES = 20 * 1024 * 1024;
export const PHOTO_MIN_SHORT_SIDE = 1000;
/** The browser shrinks each photo to at most this long side, as a JPEG, before upload. */
export const PHOTO_UPLOAD_LONG_SIDE = 2560;
/** What one upload request may carry (Vercel Functions take request bodies up to 4.5 MB). */
export const PHOTO_UPLOAD_MAX_BYTES = 4_000_000;
/** Backstop on the server: the shrunk photo's short side. */
export const PHOTO_SERVER_MIN_SHORT_SIDE = 720;

export const VIDEO_FORMATS = ["9x16", "16x9"] as const;
export type VideoFormat = (typeof VIDEO_FORMATS)[number];
export function isVideoFormat(s: string): s is VideoFormat {
  return (VIDEO_FORMATS as readonly string[]).includes(s);
}

/** Renders per paid video: the first try plus one automatic retry (Keith can retry by hand twice more). */
export const VIDEO_AUTO_ATTEMPTS = 2;
export const VIDEO_MAX_ATTEMPTS = 4;

// ---- Video clips (buyers can mix short phone videos in with their photos) ----

/** Clip uploads are off unless VIDEO_CLIPS=1 (and the add-on itself is on), so they can ship dark. */
export function clipsEnabled(): boolean {
  return videoAddonEnabled() && process.env.VIDEO_CLIPS === "1";
}
/** Clips per video. They count toward PHOTO_MAX like photos. */
export const CLIP_MAX = 5;
/** The original file the buyer picks. It goes straight from the browser to storage. */
export const CLIP_MAX_BYTES = 200 * 1024 * 1024;
/** We keep and play only this much from the start of each clip. */
export const CLIP_MAX_SECONDS = 10;
export const CLIP_MIN_SECONDS = 1;
/** Backstop on the server: the clip's short side, in pixels. */
export const CLIP_MIN_SHORT_SIDE = 360;
/** File types a clip upload may have, by extension (storage decides the type from it). */
export const CLIP_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  "3gp": "video/3gpp",
};
