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
