import { getOrderByGiftToken } from "@/lib/db";
import { errorJson } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { getVideoForOrder } from "@/lib/video/db";
import { serveImage } from "@/lib/video/serve";

export async function GET(_req: Request, ctx: RouteContext<"/api/gift/[giftToken]/video-poster">) {
  const { giftToken } = await ctx.params;
  const order = await getOrderByGiftToken(giftToken);
  if (!order || order.status === "refunded" || isExpired(order)) return errorJson("Not found", 404);
  const video = await getVideoForOrder(order.id);
  const poster = video?.status === "delivered" ? video.outputs["9x16"]?.poster : null;
  return poster ? serveImage(poster) : errorJson("Not found", 404);
}
