import { db, getOrderByGiftToken, logEvent } from "@/lib/db";
import { errorJson, json } from "@/lib/http";

// POST: the recipient tapped "Unwrap". Recorded once so the buyer can see it was opened.
export async function POST(_req: Request, ctx: RouteContext<"/api/gift/[giftToken]/opened">) {
  const { giftToken } = await ctx.params;
  const order = await getOrderByGiftToken(giftToken);
  if (!order) return errorJson("Not found", 404);
  const rows = await db()`
    UPDATE orders SET gift_opened_at = now() WHERE id = ${order.id} AND gift_opened_at IS NULL RETURNING id`;
  if (rows.length) await logEvent(order.id, "gift_opened");
  return json({ ok: true });
}
