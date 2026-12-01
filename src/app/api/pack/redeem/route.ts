import { after } from "next/server";
import { z } from "zod";
import { db, getOrderByToken, logEvent, type Order, type Pack } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { BRAND, mockMode } from "@/lib/config";
import { prePayCheck } from "@/lib/prepay";
import { runGeneration } from "@/lib/generate";
import { alertOwner } from "@/lib/email";
import { stripeClient } from "@/lib/stripe";

// Generation runs after we answer, so allow time for ElevenLabs plus retries.
export const maxDuration = 300;

class Refused extends Error {}

// POST { token, pack }: pay for a draft with one song from a song pack, then start the song.
export async function POST(req: Request) {
  try {
    const parsed = z
      .object({ token: z.string(), pack: z.string() })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Missing draft or pack.", 400);
    const order = await getOrderByToken(parsed.data.token);
    if (!order) return errorJson("We couldn't find that song draft.", 404);
    if (order.status !== "draft" && order.status !== "checkout") {
      return json({ url: `${BRAND.siteUrl}/song/${order.token}` }); // already paid
    }
    const blocked = await prePayCheck(order);
    if (blocked) return blocked;

    // Use one song and mark the order paid together, so a song is never used without an order.
    let pack: Pack;
    try {
      pack = await db().begin(async (sql) => {
        const packs = await sql<Pack[]>`
          UPDATE song_packs SET songs_used = songs_used + 1
          WHERE token = ${parsed.data.pack} AND voided_at IS NULL AND songs_used < songs_total
          RETURNING *`;
        if (!packs[0]) throw new Refused("pack");
        const rows = await sql<Order[]>`
          UPDATE orders SET status = 'paid', paid_at = now(), amount_cents = 0, pack_id = ${packs[0].id},
            updated_at = now()
          WHERE id = ${order.id} AND status IN ('draft', 'checkout')
          RETURNING id`;
        if (!rows[0]) throw new Refused("order");
        return packs[0];
      });
    } catch (e) {
      if (e instanceof Refused) {
        return e.message === "pack"
          ? errorJson("This pack has no songs left.", 409)
          : errorJson("This order changed. Please refresh the page.", 409);
      }
      throw e;
    }

    // A checkout opened earlier for this draft must not be payable any more.
    if (order.stripe_session_id && !mockMode()) {
      try {
        await stripeClient().checkout.sessions.expire(order.stripe_session_id);
      } catch {
        /* already expired or completed (the webhook alerts on a double payment) */
      }
    }

    await logEvent(order.id, "paid", {
      pack: pack.id,
      pack_song: pack.songs_used,
      pack_total: pack.songs_total,
      amount: 0,
      utm: order.utm,
    });

    after(async () => {
      try {
        await runGeneration(order.id, "initial");
      } catch (e) {
        console.error("runGeneration crashed", e);
        await alertOwner("Generation crashed", { order: order.id, error: String(e) });
      }
    });
    return json({ url: `${BRAND.siteUrl}/song/${order.token}` });
  } catch (e) {
    return serverError(e, "pack-redeem");
  }
}
