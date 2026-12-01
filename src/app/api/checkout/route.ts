import { z } from "zod";
import { db, getOrderByToken, logEvent, type Order } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { stripeClient } from "@/lib/stripe";
import { BRAND, CURRENCY, mockMode, PRICE_CENTS } from "@/lib/config";
import { moderate } from "@/lib/moderation";
import { lyricsFields } from "@/lib/drafts";
import { FIELD_LABELS } from "@/lib/orderForm";
import { checkMusicBudget } from "@/lib/budget";

export const maxDuration = 30;

// POST { token }: lock the approved lyrics to the order and open Stripe Checkout.
export async function POST(req: Request) {
  try {
    const parsed = z.object({ token: z.string() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Missing draft.", 400);
    const order = await getOrderByToken(parsed.data.token);
    if (!order) return errorJson("We couldn't find that song draft.", 404);
    if (order.status !== "draft" && order.status !== "checkout") {
      return json({ url: `${BRAND.siteUrl}/song/${order.token}` }); // already paid
    }
    if (!order.lyrics) return errorJson("Write your lyrics first.", 400);

    // Belt and braces: the final lyrics must pass the filter before anyone pays.
    const check = await moderate(lyricsFields(order.lyrics), FIELD_LABELS);
    if (!check.ok) return errorJson(check.message, 422, { fields: { [check.field]: check.message } });

    // Don't take money we can't turn into a song.
    const minFree = Number(process.env.MUSIC_MIN_MINUTES_FOR_CHECKOUT || "5");
    const budget = await checkMusicBudget().catch(() => null);
    if (budget && budget.minutesLeft < minFree) {
      await logEvent(order.id, "checkout_blocked_budget", budget);
      return errorJson(
        "We're making a lot of songs right now and have paused new orders for a few hours. Please check back soon!",
        503,
      );
    }

    const sql = db();
    // A previous session may hold older lyrics; expire it so only the current lyrics can be paid for.
    if (order.stripe_session_id && !mockMode()) {
      try {
        await stripeClient().checkout.sessions.expire(order.stripe_session_id);
      } catch {
        /* already expired or completed */
      }
    }

    let sessionId: string;
    let url: string;
    if (mockMode()) {
      sessionId = `cs_test_mock_${order.id}`;
      url = `${BRAND.siteUrl}/song/${order.token}?paid=1`;
    } else {
      const session = await stripeClient().checkout.sessions.create({
        mode: "payment",
        // Testers get Stripe promotion codes (created in the Stripe dashboard).
        allow_promotion_codes: true,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: CURRENCY,
              unit_amount: PRICE_CENTS,
              product_data: {
                name: `Custom funny song for ${order.recipient_name}`,
                description: "AI-written, AI-sung custom song. MP3 download plus lyrics.",
              },
            },
          },
        ],
        customer_email: order.buyer_email,
        client_reference_id: order.id,
        metadata: { order_id: order.id },
        payment_intent_data: { metadata: { order_id: order.id } },
        success_url: `${BRAND.siteUrl}/song/${order.token}?paid=1`,
        cancel_url: `${BRAND.siteUrl}/create?draft=${order.token}`,
        custom_text: {
          submit: {
            message: `By paying you agree to our Terms (${BRAND.siteUrl}/terms) and Refund policy (${BRAND.siteUrl}/refunds). Songs are written and sung by AI.`,
          },
        },
      });
      if (!session.url) throw new Error("Stripe returned no checkout URL");
      sessionId = session.id;
      url = session.url;
    }

    const rows = await sql<Order[]>`
      UPDATE orders SET status = 'checkout', stripe_session_id = ${sessionId}, updated_at = now()
      WHERE id = ${order.id} AND status IN ('draft', 'checkout')
      RETURNING *`;
    if (!rows[0]) return errorJson("This order changed. Please refresh the page.", 409);
    await logEvent(order.id, "checkout_started", { session: sessionId });
    return json({ url });
  } catch (e) {
    return serverError(e, "checkout");
  }
}
