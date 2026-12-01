import { after } from "next/server";
import type Stripe from "stripe";
import { db, getOrderById, logEvent, type Order } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { verifyWebhook } from "@/lib/stripe";
import { runGeneration } from "@/lib/generate";
import { alertOwner } from "@/lib/email";
import { CURRENCY, PRICE_CENTS } from "@/lib/config";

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
  if (!amountOk(session)) {
    await logEvent(order.id, "amount_mismatch", {
      amount: session.amount_total,
      subtotal: session.amount_subtotal,
      discount,
      currency: session.currency,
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
  const sql = db();
  const rows = await sql<Order[]>`
    UPDATE orders SET status = 'paid', paid_at = now(), stripe_session_id = ${session.id},
      stripe_payment_intent = ${pi}, amount_cents = ${session.amount_total}, updated_at = now()
    WHERE id = ${order.id} AND status IN ('draft', 'checkout')
    RETURNING *`;
  if (!rows[0]) {
    await logEvent(order.id, "webhook_duplicate", { status: order.status, session: session.id });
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
}

/**
 * The full $29 USD, or $29 less a Stripe promotion code (down to $0). The discount
 * must account exactly for the difference, so no other amount starts a song.
 */
function amountOk(session: Stripe.Checkout.Session): boolean {
  if (session.currency !== CURRENCY) return false;
  const total = session.amount_total;
  if (total === PRICE_CENTS) return true;
  const subtotal = session.amount_subtotal;
  const discount = session.total_details?.amount_discount ?? 0;
  return (
    subtotal === PRICE_CENTS && total !== null && total >= 0 && total < PRICE_CENTS && discount === PRICE_CENTS - total
  );
}
