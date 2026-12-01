import { z } from "zod";
import { db, getOrderByToken, logEvent, type Order } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { publicDraft } from "@/lib/drafts";
import { mockMode } from "@/lib/config";
import { stripeClient } from "@/lib/stripe";

// POST { token, version }: switch the draft back (or forward) to one of its earlier lyric versions.
// Free: no rewrite is used. Every stored version already passed the content filter.
export async function POST(req: Request) {
  try {
    const parsed = z
      .object({ token: z.string(), version: z.number().int().min(0) })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Missing draft or version.", 400);
    const order = await getOrderByToken(parsed.data.token);
    if (!order) return errorJson("We couldn't find that song draft.", 404);
    if (order.status !== "draft" && order.status !== "checkout") {
      return errorJson("These lyrics are locked because the order is paid.", 409);
    }
    const v = parsed.data.version;
    if (v >= (order.lyrics_versions?.length ?? 0)) return errorJson("That version doesn't exist.", 400);

    // Switching reopens a draft. Expire any open Stripe page so the other lyrics can't be paid for.
    if (order.status === "checkout" && order.stripe_session_id && !mockMode()) {
      try {
        await stripeClient().checkout.sessions.expire(order.stripe_session_id);
      } catch {
        /* already expired */
      }
    }
    const rows = await db()<Order[]>`
      UPDATE orders SET lyrics = lyrics_versions -> (${v}::int), lyrics_version = ${v}, status = 'draft', updated_at = now()
      WHERE id = ${order.id} AND status IN ('draft', 'checkout') AND jsonb_array_length(lyrics_versions) > ${v}::int
        AND lyrics_versions -> (${v}::int) IS NOT NULL
      RETURNING *`;
    if (!rows[0]) return errorJson("These lyrics changed. Please refresh the page.", 409);
    await logEvent(order.id, "lyrics_version_switched", { to: v });
    return json(publicDraft(rows[0]));
  } catch (e) {
    return serverError(e, "lyrics version");
  }
}
