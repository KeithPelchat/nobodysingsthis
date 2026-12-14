import { reactionsLive } from "@/lib/reactions/db";
import { getVideoForOrder } from "@/lib/video/db";
import { getOrderByToken, getPackForOrder } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { songView } from "@/lib/songView";

// GET: polled by the download page while the song is being made.
export async function GET(_req: Request, ctx: RouteContext<"/api/song/[token]/status">) {
  const { token } = await ctx.params;
  const order = await getOrderByToken(token);
  if (!order) return errorJson("Not found", 404);
  return json(songView(order, await getPackForOrder(order), await getVideoForOrder(order.id), await reactionsLive()));
}
