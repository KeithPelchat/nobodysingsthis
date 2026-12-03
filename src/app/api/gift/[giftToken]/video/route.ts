import { getOrderByGiftToken } from "@/lib/db";
import { errorJson } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { getVideoForOrder } from "@/lib/video/db";
import { serveVideo, videoFileName } from "@/lib/video/serve";

// GET: the photo video on the recipient's gift page (phone size; ?download=1 to save it).
export async function GET(req: Request, ctx: RouteContext<"/api/gift/[giftToken]/video">) {
  const { giftToken } = await ctx.params;
  const order = await getOrderByGiftToken(giftToken);
  if (!order || order.status === "refunded" || isExpired(order)) return errorJson("Not found", 404);
  const video = await getVideoForOrder(order.id);
  const out = video?.status === "delivered" ? video.outputs["9x16"] : null;
  if (!out) return errorJson("Not found", 404);
  const download = new URL(req.url).searchParams.get("download") === "1";
  return serveVideo(req, out.path, download ? videoFileName(order.recipient_name, "9x16") : null);
}
