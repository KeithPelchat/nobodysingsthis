import { db, getOrderByToken, hashIp, clientIp, logEvent, newToken, rateLimit } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { stripeClient } from "@/lib/stripe";
import { BRAND, CURRENCY, managedPayments, mockMode, TAX_BEHAVIOR } from "@/lib/config";
import { isExpired } from "@/lib/songView";
import { VIDEO_PRICE_CENTS, VIDEO_STRIPE_TAX_CODE, videoAddonEnabled } from "@/lib/video/config";
import { getVideoForOrder, type Video } from "@/lib/video/db";

export const maxDuration = 30;

// POST: open Stripe Checkout for the $29 photo video of a delivered song. Pay first, upload after,
// so we only ever store photos from paying buyers. One video per song order.
export async function POST(req: Request, ctx: RouteContext<"/api/song/[token]/video/checkout">) {
  try {
    if (!videoAddonEnabled()) return errorJson("Not found", 404);
    const { token } = await ctx.params;
    const order = await getOrderByToken(token);
    if (!order) return errorJson("We couldn't find that song.", 404);
    if (order.status !== "delivered" || !order.takes.length || !order.lyrics || isExpired(order)) {
      return errorJson("A photo video can be added once your song is ready.", 409);
    }
    if (!(await rateLimit(`video-checkout:${hashIp(clientIp(req))}`, 10, 3600))) {
      return errorJson("Too many tries. Please wait a few minutes.", 429);
    }

    const sql = db();
    let video = await getVideoForOrder(order.id);
    if (video && video.status !== "checkout") return json({ url: `${BRAND.siteUrl}/video/${video.token}` });
    if (!video) {
      const rows = await sql<Video[]>`
        INSERT INTO videos (order_id, token) VALUES (${order.id}, ${newToken()})
        ON CONFLICT (order_id) DO NOTHING RETURNING *`;
      video = rows[0] ?? (await getVideoForOrder(order.id));
      if (!video) throw new Error("Could not create video row");
      if (video.status !== "checkout") return json({ url: `${BRAND.siteUrl}/video/${video.token}` });
    }
    // An older open session is expired so the buyer can only pay once.
    if (video.stripe_session_id && !mockMode()) {
      try {
        await stripeClient().checkout.sessions.expire(video.stripe_session_id);
      } catch {
        /* already expired or completed */
      }
    }

    let sessionId: string;
    let url: string;
    const meta = { kind: "video", video_id: video.id, order_id: order.id };
    if (mockMode()) {
      sessionId = `cs_test_mock_video_${video.id}_${Date.now()}`;
      url = `${BRAND.siteUrl}/video/${video.token}?paid=1`;
    } else {
      const managed = managedPayments();
      const session = await stripeClient().checkout.sessions.create({
        mode: "payment",
        ...(managed ? { managed_payments: { enabled: true } } : {}),
        // Stripe promotion codes work here too (the webhook checks the discount covers the gap).
        allow_promotion_codes: true,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: CURRENCY,
              unit_amount: VIDEO_PRICE_CENTS,
              ...(managed ? { tax_behavior: TAX_BEHAVIOR } : {}),
              product_data: {
                name: `Photo video of your song for ${order.recipient_name}`,
                description: "Your photos set to your song, with the lyrics on screen. MP4 in phone and TV sizes.",
                ...(managed ? { tax_code: VIDEO_STRIPE_TAX_CODE } : {}),
              },
            },
          },
        ],
        customer_email: order.buyer_email,
        client_reference_id: video.id,
        metadata: meta,
        payment_intent_data: { metadata: meta },
        success_url: `${BRAND.siteUrl}/video/${video.token}?paid=1`,
        cancel_url: `${BRAND.siteUrl}/song/${order.token}`,
        ...(managed
          ? {}
          : {
              custom_text: {
                submit: {
                  message: `By paying you agree to our Terms (${BRAND.siteUrl}/terms). You'll upload your photos on the next page.`,
                },
              },
            }),
      });
      if (!session.url) throw new Error("Stripe returned no checkout URL");
      sessionId = session.id;
      url = session.url;
    }
    const rows = await sql<Video[]>`
      UPDATE videos SET stripe_session_id = ${sessionId}, updated_at = now()
      WHERE id = ${video.id} AND status = 'checkout' RETURNING *`;
    if (!rows[0]) return json({ url: `${BRAND.siteUrl}/video/${video.token}` });
    await logEvent(order.id, "video_checkout_started", { video: video.id, session: sessionId });
    return json({ url });
  } catch (e) {
    return serverError(e, "video-checkout");
  }
}
