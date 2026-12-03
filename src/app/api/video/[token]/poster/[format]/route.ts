import { errorJson } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { isVideoFormat } from "@/lib/video/config";
import { getVideoWithOrder } from "@/lib/video/db";
import { serveImage } from "@/lib/video/serve";

export async function GET(_req: Request, ctx: RouteContext<"/api/video/[token]/poster/[format]">) {
  const { token, format } = await ctx.params;
  if (!isVideoFormat(format)) return errorJson("Not found", 404);
  const found = await getVideoWithOrder(token);
  if (!found || found.video.status !== "delivered" || isExpired(found.order)) return errorJson("Not found", 404);
  const poster = found.video.outputs[format]?.poster;
  return poster ? serveImage(poster) : errorJson("Not found", 404);
}
