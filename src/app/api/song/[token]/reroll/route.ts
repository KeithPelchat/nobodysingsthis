import { after } from "next/server";
import { getOrderByToken, logEvent } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { claimGeneration, executeGeneration } from "@/lib/generate";
import { isExpired } from "@/lib/songView";
import { alertOwner } from "@/lib/email";

export const maxDuration = 300;

// POST: the one free re-roll. Same locked lyrics, new takes. The slot is claimed
// atomically before we answer, so any second request is refused, even a direct one.
export async function POST(_req: Request, ctx: RouteContext<"/api/song/[token]/reroll">) {
  const { token } = await ctx.params;
  const order = await getOrderByToken(token);
  if (!order) return errorJson("Not found", 404);
  if (isExpired(order)) return errorJson("This link has expired.", 410);

  const claimed = await claimGeneration(order.id, "reroll");
  if (!claimed) {
    await logEvent(order.id, "reroll_refused", { status: order.status, reroll_used: order.reroll_used });
    if (order.reroll_used || order.generations_used >= 2) {
      return errorJson("The free re-roll has already been used for this song.", 409);
    }
    return errorJson("Your song isn't ready yet.", 409);
  }

  after(async () => {
    try {
      await executeGeneration(claimed, "reroll");
    } catch (e) {
      console.error("reroll crashed", e);
      await alertOwner("Re-roll crashed", { order: order.id, error: String(e) });
    }
  });
  return json({ started: true }, 202);
}
