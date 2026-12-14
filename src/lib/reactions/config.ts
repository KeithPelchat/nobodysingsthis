import { mockMode } from "@/lib/config";

/**
 * Reactions and reviews. Off unless REACTIONS=1, so it can ship dark. In production it also needs
 * REACTION_COUPON_ID (the Stripe coupon behind the free-song codes), so nobody is promised a code
 * we can't make. The table check lives in ./db (reactionsReady).
 */
export function reactionsFlag(): boolean {
  if (process.env.REACTIONS !== "1") return false;
  return mockMode() || Boolean(process.env.REACTION_COUPON_ID);
}

/** The exact consent wording shown is identified by this date. Change it whenever the wording changes. */
export const CONSENT_VERSION = "2026-12-15";

export const REACTION_MIN_SECONDS = 10;
export const REACTION_MAX_SECONDS = 300;
export const REACTION_MAX_BYTES = 200 * 1024 * 1024;
/** File types a reaction upload may have, by extension (storage decides the type from it). */
export const REACTION_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

export const REVIEW_MAX_CHARS = 600;
export const NAME_MAX_CHARS = 40;
export const CONTEXT_MAX_CHARS = 80;
/** Per order, to stop floods. */
export const MAX_VIDEOS_PER_ORDER = 3;
export const MAX_TEXTS_PER_ORDER = 6;

/** The free-song code: one use, this many days. */
export const REWARD_DAYS = 60;

/** Unconsented rows and their files are deleted this many days after upload. */
export const UNCONSENTED_KEEP_DAYS = 30;

export const REJECT_REASONS = ["off-topic", "profanity or slurs", "private info", "spam", "not about us"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export const USE_PLACES = ["site", "instagram", "tiktok", "youtube", "facebook", "threads", "ad"] as const;
