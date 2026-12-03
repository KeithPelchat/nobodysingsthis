import { z } from "zod";
import { db, getOrderByToken, logEvent, type Order } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { stripeClient } from "@/lib/stripe";
import { BRAND, CURRENCY, isPackSize, managedPayments, mockMode, PACKS, STRIPE_TAX_CODE, TAX_BEHAVIOR } from "@/lib/config";
import { prePayCheck } from "@/lib/prepay";

export const maxDuration = 30;

// POST { token, pack? }: lock the approved lyrics to the order and open Stripe Checkout.
// pack is 1 (a single song, the default), 3 or 5. A pack's first song is this order.
export async function POST(req: Request) {
  try {
    const parsed = z
      .object({ token: z.string(), pack: z.number().int().optional() })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Missing draft.", 400);
    const pack = parsed.data.pack ?? 1;
    if (!isPackSize(pack)) return errorJson("Pick 1, 3 or 5 songs.", 400);
    const order = await getOrderByToken(parsed.data.token);
    if (!order) return errorJson("We couldn't find that song draft.", 404);
    if (order.status !== "draft" && order.status !== "checkout") {
      return json({ url: `${BRAND.siteUrl}/song/${order.token}` }); // already paid
    }
    const blocked = await prePayCheck(order);
    if (blocked) return blocked;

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
      sessionId = `cs_test_mock_${order.id}_${pack}`;
      url = `${BRAND.siteUrl}/song/${order.token}?paid=1`;
    } else {
      const managed = managedPayments();
      const session = await stripeClient().checkout.sessions.create({
        mode: "payment",
        // Managed Payments: Stripe/Link is the seller of record and handles tax, fraud and disputes.
        // It needs an eligible tax code on the product. Checkout collects the billing address for tax.
        ...(managed ? { managed_payments: { enabled: true } } : {}),
        // Stripe promotion codes (created in the Stripe dashboard) work on songs and packs. Limit
        // a 100%-off code's redemptions or products in Stripe: on a pack it gives away every song.
        allow_promotion_codes: true,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: CURRENCY,
              unit_amount: PACKS[pack].cents,
              ...(managed ? { tax_behavior: TAX_BEHAVIOR } : {}),
              product_data:
                pack === 1
                  ? {
                      name: `Custom funny song for ${order.recipient_name}`,
                      description: "AI-written, AI-sung custom song. MP3 download plus lyrics.",
                      ...(managed ? { tax_code: STRIPE_TAX_CODE } : {}),
                    }
                  : {
                      name: `${pack}-song pack`,
                      description: `${pack} custom funny songs. The first one, for ${order.recipient_name}, starts right away. Make the other ${pack - 1} any time.`,
                      ...(managed ? { tax_code: STRIPE_TAX_CODE } : {}),
                    },
            },
          },
        ],
        customer_email: order.buyer_email,
        client_reference_id: order.id,
        metadata: { order_id: order.id, pack: String(pack) },
        payment_intent_data: { metadata: { order_id: order.id, pack: String(pack) } },
        success_url: `${BRAND.siteUrl}/song/${order.token}?paid=1`,
        cancel_url: `${BRAND.siteUrl}/create?draft=${order.token}`,
        // Stripe refuses custom_text with Managed Payments ("You cannot use custom_text with Managed
        // Payments"). Our create page already shows the Terms and Refund policy next to the pay button.
        ...(managed
          ? {}
          : {
              custom_text: {
                submit: {
                  message: `By paying you agree to our Terms (${BRAND.siteUrl}/terms) and Refund policy (${BRAND.siteUrl}/refunds). Songs are written and sung by AI.`,
                },
              },
            }),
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
    await logEvent(order.id, "checkout_started", { session: sessionId, pack });
    return json({ url });
  } catch (e) {
    return serverError(e, "checkout");
  }
}
