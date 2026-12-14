import { reactionsLive } from "@/lib/reactions/db";
import { getVideoForOrder } from "@/lib/video/db";
import { z } from "zod";
import { db, getOrderByToken, getPackForOrder, logEvent, newToken, rateLimit, type Order } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { moderate } from "@/lib/moderation";
import { isExpired, songView } from "@/lib/songView";
import { GIFT_FROM_MAX, GIFT_NOTE_MAX } from "@/lib/config";

export const maxDuration = 30;


const GiftSchema = z.object({
  from: z.string().trim().min(1, "Add who it's from.").max(GIFT_FROM_MAX, `Keep this under ${GIFT_FROM_MAX} characters.`),
  note: z.string().trim().max(GIFT_NOTE_MAX, `Keep the note under ${GIFT_NOTE_MAX} characters.`).default(""),
  take: z.number().int().min(0),
});

const LABELS = { giftFrom: "From", giftNote: "Gift note" };

// PUT { from, note, take }: create or update the recipient's gift link (buyer's token required).
export async function PUT(req: Request, ctx: RouteContext<"/api/song/[token]/gift">) {
  try {
    const { token } = await ctx.params;
    const order = await getOrderByToken(token);
    if (!order) return errorJson("Not found", 404);
    if (isExpired(order)) return errorJson("This song has expired.", 410);
    if (!order.takes.length || order.status === "refunded" || order.status === "failed") {
      return errorJson("The song isn't ready to gift yet.", 409);
    }

    const parsed = GiftSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0] === "note" ? "giftNote" : issue?.path[0] === "from" ? "giftFrom" : "form";
      return errorJson(issue?.message ?? "Check the gift details.", 400, { fields: { [field]: issue?.message } });
    }
    const { from, note, take } = parsed.data;
    if (!order.takes[take]) return errorJson("Pick one of your takes.", 400);

    if (!(await rateLimit(`gift:${order.id}`, 20, 3600))) {
      return errorJson("Too many changes in a short time. Try again in a bit.", 429);
    }
    const check = await moderate({ giftFrom: from, giftNote: note }, LABELS, { nameFields: ["giftFrom"] });
    if (!check.ok) return errorJson(check.message, 422, { fields: { [check.field]: check.message } });

    const rows = await db()<Order[]>`
      UPDATE orders SET
        gift_token = COALESCE(gift_token, ${newToken()}),
        gift_from = ${from}, gift_note = ${note}, gift_take = ${take},
        gift_updated_at = now(), updated_at = now()
      WHERE id = ${order.id}
      RETURNING *`;
    await logEvent(order.id, order.gift_token ? "gift_updated" : "gift_created", { take });
    return json(songView(rows[0], await getPackForOrder(rows[0]), await getVideoForOrder(rows[0].id), await reactionsLive()));
  } catch (e) {
    return serverError(e, "gift");
  }
}
