import { after } from "next/server";
import type Stripe from "stripe";
import { db, getOrderById, logEvent, newToken, type Order, type Pack } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { verifyWebhook } from "@/lib/stripe";
import { runGeneration } from "@/lib/generate";
import { alertOwner, sendPackReceipt, sendVideoUploadLink } from "@/lib/email";
import { packUrl } from "@/lib/songView";
import { BRAND, CURRENCY, isPackSize, PACKS, type PackSize } from "@/lib/config";
import { VIDEO_PRICE_CENTS } from "@/lib/video/config";
import { videosReady, type Video } from "@/lib/video/db";

// Generation runs after we answer Stripe, so allow time for ElevenLabs plus retries.
export const maxDuration = 300;

// The ONLY place a song generation is started for a new order (AC 9).
export async function POST(req: Request) {
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = verifyWebhook(raw, req.headers.get("stripe-signature"));
  } catch (e) {
    console.warn("Stripe webhook rejected:", (e as Error).message);
    return errorJson("Invalid signature", 400);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.kind === "video") {
          // The photo video add-on: only a fully paid session at exactly the video price counts.
          if (session.payment_status === "paid") await handleVideoPaid(session);
          break;
        }
        // "paid", or a 100%-off promo code ($0, no PaymentIntent). Async methods confirm later.
        const free = session.payment_status === "no_payment_required" && session.amount_total === 0;
        if (session.payment_status !== "paid" && !free) break;
        await handlePaid(session);
        break;
      }
      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
        if (pi && charge.refunded) {
          const rows = await db()<Order[]>`
            UPDATE orders SET status = 'refunded', updated_at = now()
            WHERE stripe_payment_intent = ${pi} RETURNING *`;
          if (rows[0]) await logEvent(rows[0].id, "refunded", { charge: charge.id });
          // A refunded pack keeps the songs already made, but its unused songs are cancelled.
          const packs = await db()<Pack[]>`
            UPDATE song_packs SET voided_at = now()
            WHERE stripe_payment_intent = ${pi} AND voided_at IS NULL RETURNING *`;
          if (packs[0]) await logEvent(packs[0].first_order_id, "pack_voided", { pack: packs[0].id, charge: charge.id });
          // A refunded photo video stops wherever it is (no render starts after this).
          const vids = (await videosReady())
            ? await db()<Video[]>`
                UPDATE videos SET status = 'refunded', updated_at = now()
                WHERE stripe_payment_intent = ${pi} AND status <> 'refunded' RETURNING *`
            : [];
          if (vids[0]) await logEvent(vids[0].order_id, "video_refunded", { video: vids[0].id, charge: charge.id });
        }
        break;
      }
      default:
        break;
    }
    return json({ received: true });
  } catch (e) {
    console.error("Stripe webhook handler failed", e);
    // 500 makes Stripe retry later; the handlers are idempotent.
    return errorJson("Handler error", 500);
  }
}

async function handlePaid(session: Stripe.Checkout.Session) {
  const orderId = session.metadata?.order_id || session.client_reference_id;
  if (!orderId) {
    await alertOwner("Paid Stripe session with no order id", { session: session.id });
    return;
  }
  const order = await getOrderById(orderId);
  if (!order) {
    await alertOwner("Paid Stripe session for an unknown order", { session: session.id, orderId });
    return;
  }
  const discount = session.total_details?.amount_discount ?? 0;
  const packMeta = Number(session.metadata?.pack || "1");
  const pack: PackSize | null = isPackSize(packMeta) ? packMeta : null;
  if (!pack || !amountOk(session, pack)) {
    await logEvent(order.id, "amount_mismatch", {
      amount: session.amount_total,
      subtotal: session.amount_subtotal,
      discount,
      currency: session.currency,
      pack: session.metadata?.pack ?? null,
    });
    await alertOwner("Payment amount mismatch (no song started)", {
      order: order.id,
      amount: session.amount_total,
      currency: session.currency,
    });
    return;
  }
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;

  // Idempotent: only a draft/checkout order moves to paid. Stripe retries do nothing.
  // For a pack, the pack is created in the same transaction, with this order as song 1.
  let newPack: Pack | null = null;
  const paid = await db().begin(async (sql) => {
    const rows = await sql<Order[]>`
      UPDATE orders SET status = 'paid', paid_at = now(), stripe_session_id = ${session.id},
        stripe_payment_intent = ${pi}, amount_cents = ${usdAmounts(session).total}, updated_at = now()
      WHERE id = ${order.id} AND status IN ('draft', 'checkout')
      RETURNING *`;
    if (!rows[0] || pack === 1) return rows[0] ?? null;
    const packs = await sql<Pack[]>`
      INSERT INTO song_packs (token, buyer_email, songs_total, songs_used, amount_cents,
        stripe_session_id, stripe_payment_intent, first_order_id)
      VALUES (${newToken()}, ${order.buyer_email}, ${PACKS[pack].songs}, 1, ${usdAmounts(session).total},
        ${session.id}, ${pi}, ${order.id})
      RETURNING *`;
    await sql`UPDATE orders SET pack_id = ${packs[0].id} WHERE id = ${order.id}`;
    newPack = packs[0];
    return rows[0];
  });
  if (!paid) {
    await logEvent(order.id, "webhook_duplicate", { status: order.status, session: session.id });
    // Paid by card after the order already used a pack song (two tabs): the card payment is extra.
    if (order.pack_id && order.amount_cents === 0 && order.stripe_session_id === session.id) {
      await alertOwner("Order paid twice (pack song + card). Refund the card payment.", {
        order: order.id,
        buyer: order.buyer_email,
        stripe_payment_intent: pi,
      });
    }
    return;
  }
  if (order.stripe_session_id && order.stripe_session_id !== session.id) {
    await logEvent(order.id, "session_mismatch", { expected: order.stripe_session_id, got: session.id });
  }
  await logEvent(order.id, "paid", {
    session: session.id,
    amount: session.amount_total,
    discount,
    promo: discount > 0,
    pack,
    utm: order.utm,
  });

  const pack1 = newPack as Pack | null;
  if (pack1) await logEvent(order.id, "pack_created", { pack: pack1.id, songs: pack1.songs_total });

  after(async () => {
    if (pack1) {
      try {
        await sendPackReceipt({
          to: order.buyer_email,
          total: pack1.songs_total,
          url: packUrl(pack1.token),
          recipientName: order.recipient_name,
          packId: pack1.id,
        });
      } catch (e) {
        await logEvent(order.id, "pack_email_failed", { error: String(e) });
        await alertOwner("Pack receipt email failed", { order: order.id, pack: pack1.id, error: String(e) });
      }
    }
    try {
      await runGeneration(order.id, "initial");
    } catch (e) {
      console.error("runGeneration crashed", e);
      await alertOwner("Generation crashed", { order: order.id, error: String(e) });
    }
  });
}

/**
 * A single song: the full $29 USD, or $29 less a Stripe promotion code (down to $0). The
 * discount must account exactly for the difference, so no other amount starts a song.
 * A pack: exactly its price (promotion codes are off for packs).
 */
/**
 * Amounts in the price's own currency (USD). With Managed Payments, Adaptive Pricing can charge the
 * buyer in their local currency; Stripe then reports the USD amounts under currency_conversion.
 */
function usdAmounts(session: Stripe.Checkout.Session) {
  const cc = session.currency_conversion;
  return cc
    ? { currency: cc.source_currency, subtotal: cc.amount_subtotal, total: cc.amount_total }
    : { currency: session.currency, subtotal: session.amount_subtotal, total: session.amount_total };
}

/**
 * The session must be for this pack's price. The subtotal (before discounts and tax) is checked,
 * because tax may be added on top and the buyer may pay in another currency. Packs take no discounts;
 * a single song may use a promotion code (only ones created in our Stripe dashboard exist).
 */
function amountOk(session: Stripe.Checkout.Session, pack: PackSize): boolean {
  const usd = usdAmounts(session);
  if (usd.currency !== CURRENCY || usd.subtotal !== PACKS[pack].cents) return false;
  // These three are all in the buyer's currency. Tax only ever adds to the total.
  const discount = session.total_details?.amount_discount ?? 0;
  const subtotal = session.amount_subtotal ?? 0;
  const total = session.amount_total;
  if (pack !== 1 && discount !== 0) return false;
  return total !== null && discount >= 0 && discount <= subtotal && total >= subtotal - discount;
}

/**
 * The $29 photo video. Exactly the video price in USD, no discount (promotion codes are off),
 * or nothing unlocks. Idempotent: only a video still at checkout moves to paid.
 */
async function handleVideoPaid(session: Stripe.Checkout.Session) {
  const videoId = session.metadata?.video_id || session.client_reference_id;
  const rows0 = videoId ? await db()<Video[]>`SELECT * FROM videos WHERE id = ${videoId}` : [];
  const video = rows0[0];
  if (!video) {
    await alertOwner("Paid video session for an unknown video", { session: session.id, videoId });
    return;
  }
  const usd = usdAmounts(session);
  const discount = session.total_details?.amount_discount ?? 0;
  const total = session.amount_total ?? 0;
  const subtotal = session.amount_subtotal ?? 0;
  if (usd.currency !== CURRENCY || usd.subtotal !== VIDEO_PRICE_CENTS || discount !== 0 || total < subtotal) {
    await logEvent(video.order_id, "video_amount_mismatch", {
      video: video.id,
      amount: session.amount_total,
      subtotal: session.amount_subtotal,
      discount,
      currency: session.currency,
    });
    await alertOwner("Video payment amount mismatch (upload page not unlocked)", {
      video: video.id,
      amount: session.amount_total,
      currency: session.currency,
    });
    return;
  }
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
  const rows = await db()<Video[]>`
    UPDATE videos SET status = 'paid', paid_at = now(), stripe_session_id = ${session.id},
      stripe_payment_intent = ${pi}, amount_cents = ${usd.total}, updated_at = now()
    WHERE id = ${video.id} AND status = 'checkout'
    RETURNING *`;
  if (!rows[0]) {
    await logEvent(video.order_id, "video_webhook_duplicate", { video: video.id, status: video.status, session: session.id });
    if (video.stripe_session_id && video.stripe_session_id !== session.id) {
      await alertOwner("Video paid twice? A second session completed. Check Stripe and refund one.", {
        video: video.id,
        session: session.id,
        stripe_payment_intent: pi,
      });
    }
    return;
  }
  await logEvent(video.order_id, "video_paid", { video: video.id, session: session.id, amount: usd.total });
  const order = await getOrderById(video.order_id);
  if (!order) return;
  after(async () => {
    try {
      await sendVideoUploadLink({
        to: order.buyer_email,
        recipientName: order.recipient_name,
        link: `${BRAND.siteUrl}/video/${video.token}`,
        videoId: video.id,
      });
    } catch (e) {
      await alertOwner("Video upload-link email failed", { video: video.id, error: String(e) });
    }
  });
}
