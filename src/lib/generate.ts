import { db, getPackForOrder, logEvent, packSongsLeft, type Order, type Take } from "./db";
import { packUrl } from "./songView";
import { composeTake, MusicError } from "./music";
import { saveSong } from "./storage";
import { alertOwner, sendSongReady } from "./email";
import { markShareAsked, reactionsLive } from "./reactions/db";
import { BRAND, mockMode, FILE_TTL_DAYS, MAX_GENERATIONS, MUSIC_RETRIES, takesPerGeneration, type StyleKey } from "./config";
import { checkMusicBudget } from "./budget";

const retryDelayMs = (attempt: number) => (mockMode() ? 100 : 3000 * (attempt + 1));

export type GenerationKind = "initial" | "reroll";

/**
 * Atomically claim a generation slot. This is the only place generations_used goes up,
 * and the WHERE clause plus the DB CHECK constraint make a 3rd generation impossible.
 */
export async function claimGeneration(orderId: string, kind: GenerationKind): Promise<Order | null> {
  const sql = db();
  const rows =
    kind === "initial"
      ? await sql<Order[]>`
          UPDATE orders SET status = 'generating', generations_used = generations_used + 1,
            generating_since = now(), last_error = NULL, updated_at = now()
          WHERE id = ${orderId} AND status = 'paid' AND generations_used = 0
          RETURNING *`
      : await sql<Order[]>`
          UPDATE orders SET status = 'generating', generations_used = generations_used + 1,
            reroll_used = true, generating_since = now(), updated_at = now()
          WHERE id = ${orderId} AND status = 'delivered' AND generations_used = 1
            AND reroll_used = false AND generations_used < ${MAX_GENERATIONS}
            AND expires_at > now()
          RETURNING *`;
  return rows[0] ?? null;
}

async function oneTakeWithRetries(order: Order, round: number, index: number): Promise<Take> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MUSIC_RETRIES; attempt++) {
    try {
      await db()`UPDATE orders SET attempts = attempts + 1 WHERE id = ${order.id}`;
      const result = await composeTake(order.lyrics!, order.style as StyleKey, order.voice);
      const blobPath = await saveSong(order.id, result.audio, result.contentType);
      await db()`UPDATE orders SET music_ms_used = music_ms_used + ${result.durationMs} WHERE id = ${order.id}`;
      await logEvent(order.id, "take_ok", { round, index, attempt, durationMs: result.durationMs, songId: result.songId });
      return { round, index, blobPath, durationMs: result.durationMs, createdAt: new Date().toISOString() };
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      await logEvent(order.id, "take_error", { round, index, attempt, error: msg.slice(0, 500) });
      if (e instanceof MusicError && !e.retryable) break;
      if (attempt < MUSIC_RETRIES) await new Promise((r) => setTimeout(r, retryDelayMs(attempt)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/**
 * Run a paid generation or the re-roll. Safe to call more than once: only the
 * caller that wins the claim does any work. Returns false if the claim was refused.
 */
export async function runGeneration(orderId: string, kind: GenerationKind): Promise<boolean> {
  const order = await claimGeneration(orderId, kind);
  if (!order) {
    await logEvent(orderId, "generation_refused", { kind });
    return false;
  }
  await executeGeneration(order, kind);
  return true;
}

/** Do the work for an order whose generation slot was already claimed. */
export async function executeGeneration(order: Order, kind: GenerationKind): Promise<void> {
  const round = order.generations_used; // 1 or 2 after the claim
  await logEvent(order.id, "generation_start", { kind, round });

  try {
    if (!order.lyrics) throw new Error("Order has no locked lyrics");
    const n = takesPerGeneration();
    const takes = await Promise.all(Array.from({ length: n }, (_, i) => oneTakeWithRetries(order, round, i)));

    const sql = db();
    if (kind === "initial") {
      await sql`
        UPDATE orders SET status = 'delivered', takes = takes || ${sql.json(takes as never)},
          delivered_at = now(), expires_at = now() + make_interval(days => ${FILE_TTL_DAYS}),
          generating_since = NULL, updated_at = now()
        WHERE id = ${order.id}`;
      await logEvent(order.id, "delivered", { takes: takes.length });
      try {
        const pack = await getPackForOrder(order);
        const left = pack ? packSongsLeft(pack) : 0;
        const share = await reactionsLive().catch(() => false);
        await sendSongReady({
          to: order.buyer_email,
          recipientName: order.recipient_name,
          link: `${BRAND.siteUrl}/song/${order.token}`,
          orderId: order.id,
          pack: pack && left > 0 ? { url: packUrl(pack.token), left, total: pack.songs_total } : undefined,
          shareUrl: share ? `${BRAND.siteUrl}/song/${order.token}/share` : undefined,
        });
        await sql`UPDATE orders SET buyer_emailed_at = now() WHERE id = ${order.id}`;
        if (share) await markShareAsked(order.id, "email");
        await logEvent(order.id, "buyer_emailed");
      } catch (e) {
        await logEvent(order.id, "buyer_email_failed", { error: String(e) });
        await alertOwner("Buyer email failed", { order: order.id, error: String(e) });
      }
    } else {
      await sql`
        UPDATE orders SET status = 'delivered', takes = takes || ${sql.json(takes as never)},
          generating_since = NULL, updated_at = now()
        WHERE id = ${order.id}`;
      await logEvent(order.id, "reroll_delivered", { takes: takes.length });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (kind === "initial") {
      await db()`UPDATE orders SET status = 'failed', last_error = ${msg.slice(0, 1000)},
        generating_since = NULL, updated_at = now() WHERE id = ${order.id}`;
      await logEvent(order.id, "failed", { error: msg.slice(0, 500) });
      await alertOwner("Order FAILED after retries", {
        order: order.id,
        buyer: order.buyer_email,
        recipient: order.recipient_name,
        error: msg.slice(0, 500),
        action: "Retry from the order log or refund in Stripe.",
        stripe_payment_intent: order.stripe_payment_intent,
      });
    } else {
      // Re-roll failed: the buyer keeps their first song. The re-roll stays used
      // (it cost a generation slot) and Keith decides what to do.
      await db()`UPDATE orders SET status = 'delivered', last_error = ${msg.slice(0, 1000)},
        generating_since = NULL, updated_at = now() WHERE id = ${order.id}`;
      await logEvent(order.id, "reroll_failed", { error: msg.slice(0, 500) });
      await alertOwner("Re-roll failed (buyer still has their first song)", {
        order: order.id,
        buyer: order.buyer_email,
        error: msg.slice(0, 500),
      });
    }
  } finally {
    await checkMusicBudget().catch((e) => console.error("budget check failed", e));
  }
}
