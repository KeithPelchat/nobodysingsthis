import { db, getOrderByGiftToken, getOrderByToken, isWellFormedToken, logEvent, type Order } from "@/lib/db";
import { isExpired } from "@/lib/songView";
import { reactionsFlag } from "./config";

export type TestimonialKind = "review" | "thank_you" | "video";
export type TestimonialSource = "buyer" | "recipient";
export type TestimonialStatus = "uploading" | "pending" | "held" | "approved" | "rejected" | "withdrawn";

export type FrameCheck = {
  safety: "ok" | "sexual" | "minor_sexual" | "graphic_violence" | "hate" | "other_unsafe";
  person_visible: boolean;
  anyone_looks_under_18: boolean;
  people_count: number;
  model: string;
  at: string;
};

export type SubjectConsent = {
  name: string;
  signed_at: string;
  ip_hash: string;
  /** site_social, or site_social_ads when they also agreed to ads. */
  scope: "site_social" | "site_social_ads";
  consent_version: string;
  withdrawn_at?: string;
};

export type Testimonial = {
  id: string;
  order_id: string;
  kind: TestimonialKind;
  source: TestimonialSource;
  status: TestimonialStatus;
  rating: number | null;
  body: string | null;
  display_name: string | null;
  context_line: string | null;
  original_path: string | null;
  poster_path: string | null;
  sheet_path: string | null;
  seconds: number | null;
  bytes: number | null;
  w: number | null;
  h: number | null;
  safety: FrameCheck | null;
  held_reason: string | null;
  exports: Record<string, unknown>;
  rights_ok_at: Date | null;
  people_ok_at: Date | null;
  marketing_ok_at: Date | null;
  marketing_scope: "site_social" | "site_social_ads" | null;
  minors_present: boolean;
  consent_version: string | null;
  consent_ip_hash: string | null;
  consent_token: string | null;
  subject_consents: SubjectConsent[];
  incentivized: boolean;
  reward_code: string | null;
  reward_stripe_id: string | null;
  reward_issued_at: Date | null;
  reward_note: string | null;
  approved_scope: "site" | "site_social" | "site_social_ads" | null;
  reviewed_at: Date | null;
  reject_reason: string | null;
  featured: boolean;
  feature_rank: number | null;
  withdrawn_at: Date | null;
  files_deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

let tableReady = false;
/** True once the testimonials table exists, so this code can ship before the SQL runs. */
export async function testimonialsReady(): Promise<boolean> {
  if (tableReady) return true;
  const rows = await db()<{ ok: boolean }[]>`SELECT to_regclass('public.testimonials') IS NOT NULL AS ok`;
  tableReady = Boolean(rows[0]?.ok);
  return tableReady;
}

/** REACTIONS=1 (with its coupon) and the table exists. */
export async function reactionsLive(): Promise<boolean> {
  return reactionsFlag() && (await testimonialsReady());
}

/** The order behind a share link, if sharing is open for it: delivered and not expired. */
export async function orderForShare(source: TestimonialSource, token: string): Promise<Order | null> {
  if (!isWellFormedToken(token)) return null;
  const order = source === "buyer" ? await getOrderByToken(token) : await getOrderByGiftToken(token);
  if (!order || order.status !== "delivered" || !order.takes.length || isExpired(order)) return null;
  return order;
}

export async function getTestimonial(id: string): Promise<Testimonial | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const rows = await db()<Testimonial[]>`SELECT * FROM testimonials WHERE id = ${id}`;
  return rows[0] ?? null;
}

export async function getByConsentToken(token: string): Promise<Testimonial | null> {
  if (!isWellFormedToken(token)) return null;
  const rows = await db()<Testimonial[]>`SELECT * FROM testimonials WHERE consent_token = ${token}`;
  return rows[0] ?? null;
}

/** The order's reward, if one was issued (to anyone). */
export async function rewardForOrder(orderId: string): Promise<Testimonial | null> {
  const rows = await db()<Testimonial[]>`SELECT * FROM testimonials WHERE order_id = ${orderId} AND reward_issued_at IS NOT NULL`;
  return rows[0] ?? null;
}

export function testimonialFiles(t: Testimonial): string[] {
  return [t.original_path, t.poster_path, t.sheet_path].filter((p): p is string => Boolean(p));
}

/** Signers who haven't withdrawn. */
export const activeSigners = (t: Testimonial) => t.subject_consents.filter((s) => !s.withdrawn_at);

/** The first time the "film the reveal" ask is shown for an order (song page or email). */
export async function markShareAsked(orderId: string, where: "song_page" | "email"): Promise<void> {
  const rows = await db()`UPDATE orders SET share_prompted_at = now() WHERE id = ${orderId} AND share_prompted_at IS NULL RETURNING id`;
  await logEvent(orderId, "share_ask_shown", { where, first: rows.length > 0 });
}
