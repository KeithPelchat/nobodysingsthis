import { logEvent, type Order } from "./db";
import { errorJson } from "./http";
import { moderate } from "./moderation";
import { lyricsFields } from "./drafts";
import { FIELD_LABELS } from "./orderForm";
import { checkMusicBudget } from "./budget";

/**
 * Checks that run before an order is paid for, by card or with a pack song.
 * Returns an error response, or null when the order may go ahead.
 */
export async function prePayCheck(order: Order): Promise<Response | null> {
  if (!order.lyrics) return errorJson("Write your lyrics first.", 400);

  // Belt and braces: the final lyrics must pass the filter before anyone pays.
  const check = await moderate(lyricsFields(order.lyrics), FIELD_LABELS);
  if (!check.ok) return errorJson(check.message, 422, { fields: { [check.field]: check.message } });

  // Don't take money (or a pack song) we can't turn into a song.
  const minFree = Number(process.env.MUSIC_MIN_MINUTES_FOR_CHECKOUT || "5");
  const budget = await checkMusicBudget().catch(() => null);
  if (budget && budget.minutesLeft < minFree) {
    await logEvent(order.id, "checkout_blocked_budget", budget);
    return errorJson(
      "We're making a lot of songs right now and have paused new orders for a few hours. Please check back soon!",
      503,
    );
  }
  return null;
}
