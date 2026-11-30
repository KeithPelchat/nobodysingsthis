import Stripe from "stripe";

let stripe: Stripe | null = null;

export function stripeClient(): Stripe {
  if (!stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    stripe = new Stripe(key);
  }
  return stripe;
}

/** Verify a webhook. Uses STRIPE_WEBHOOK_SECRET. Throws if the signature is wrong. */
export function verifyWebhook(rawBody: string, signature: string | null): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  if (!signature) throw new Error("Missing stripe-signature header");
  // constructEvent needs only the secret; a dummy key keeps it usable in tests.
  const s = stripe ?? new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_dummy");
  return s.webhooks.constructEvent(rawBody, signature, secret);
}
