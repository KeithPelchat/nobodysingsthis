import { randomBytes } from "node:crypto";
import { mockMode } from "@/lib/config";
import { alertOwner } from "@/lib/email";
import { db, logEvent } from "@/lib/db";
import { stripeClient } from "@/lib/stripe";
import { REACTION_MIN_SECONDS, REWARD_DAYS } from "./config";
import type { Testimonial } from "./db";

/**
 * Why a reaction video gets no free-song code, in words the uploader sees, or null when it
 * qualifies. Only objective checks (FTC 16 CFR 465.4): nothing about how happy anyone looks.
 */
export function rewardBlocker(t: Testimonial, opts: { safetyReviewed?: boolean } = {}): string | null {
  if (t.kind !== "video") return "Codes are for reaction videos.";
  if (!t.rights_ok_at || !t.people_ok_at || !t.marketing_ok_at) return "A required box wasn't ticked, so we can't give a code for this one.";
  if ((t.seconds ?? 0) < REACTION_MIN_SECONDS) return `The video is under ${REACTION_MIN_SECONDS} seconds, so it doesn't qualify for a code.`;
  if (!t.safety) return "We couldn't check the video yet.";
  if (!t.safety.person_visible) return "We couldn't see a person in the video, so it doesn't qualify for a code.";
  if (t.safety.safety !== "ok" && !opts.safetyReviewed) return "Our team needs to take a look at this video first. We'll email you if it qualifies.";
  return null;
}

/** A short code people can type: NST-XXXX-XXXX (no 0/O or 1/I). */
function newCode(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(8);
  const part = (o: number) => Array.from(b.subarray(o, o + 4), (x) => abc[x % abc.length]).join("");
  return `NST-${part(0)}-${part(4)}`;
}

/**
 * Give the order's one free-song code to this reaction, if it qualifies and the order has none yet.
 * Claims the order's reward slot in the database first (a unique index allows one per order), then
 * makes the Stripe promotion code; if Stripe fails, the slot is released and Keith is told.
 */
export async function issueReward(t: Testimonial, opts: { safetyReviewed?: boolean } = {}): Promise<{ code: string | null; note: string | null }> {
  if (t.safety?.safety === "minor_sexual") return { code: null, note: "Not eligible." };
  const blocker = rewardBlocker(t, opts);
  if (blocker) {
    await db()`UPDATE testimonials SET reward_note = ${blocker}, updated_at = now() WHERE id = ${t.id}`;
    return { code: null, note: blocker };
  }
  const already = "This order already got its free-song code, so this one doesn't get another.";
  let claimed: Testimonial[];
  try {
    claimed = await db()<Testimonial[]>`
      UPDATE testimonials SET reward_issued_at = now(), incentivized = true, updated_at = now()
      WHERE id = ${t.id} AND reward_issued_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM testimonials x WHERE x.order_id = ${t.order_id} AND x.reward_issued_at IS NOT NULL)
      RETURNING *`;
  } catch {
    claimed = []; // the one-per-order index refused a second claim made at the same moment
  }
  if (!claimed[0]) {
    await db()`UPDATE testimonials SET reward_note = ${already}, updated_at = now() WHERE id = ${t.id}`;
    return { code: null, note: already };
  }

  const code = newCode();
  let stripeId: string;
  try {
    if (mockMode()) {
      stripeId = `promo_mock_${t.id.slice(0, 8)}`;
    } else {
      const coupon = process.env.REACTION_COUPON_ID;
      if (!coupon) throw new Error("REACTION_COUPON_ID is not set");
      const promo = await stripeClient().promotionCodes.create({
        promotion: { type: "coupon", coupon },
        code,
        max_redemptions: 1,
        expires_at: Math.floor(Date.now() / 1000) + REWARD_DAYS * 86400,
        metadata: { testimonial_id: t.id, order_id: t.order_id, reason: "reaction video" },
      });
      stripeId = promo.id;
    }
  } catch (e) {
    console.error("[reactions] promotion code failed", e);
    await db()`UPDATE testimonials SET reward_issued_at = NULL, incentivized = false, updated_at = now() WHERE id = ${t.id}`;
    await alertOwner("Reaction reward code failed", { testimonial: t.id, order: t.order_id, error: (e as Error).message, admin: "/api/admin/reactions" });
    const note = "Thanks! We couldn't make your code just now. We've been alerted and will email it to you.";
    await db()`UPDATE testimonials SET reward_note = ${note}, updated_at = now() WHERE id = ${t.id}`;
    return { code: null, note };
  }
  await db()`UPDATE testimonials SET reward_code = ${code}, reward_stripe_id = ${stripeId}, reward_note = NULL, updated_at = now() WHERE id = ${t.id}`;
  await logEvent(t.order_id, "reward_issued", { testimonial: t.id });
  return { code, note: null };
}
