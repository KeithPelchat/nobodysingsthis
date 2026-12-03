import { errorJson } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { isVideoFormat } from "@/lib/video/config";
import { getVideoWithOrder } from "@/lib/video/db";
import { serveVideo, videoFileName } from "@/lib/video/serve";

// GET: the finished video (?download=1 to save it). Same 30-day life as the song.
export async function GET(req: Request, ctx: RouteContext<"/api/video/[token]/file/[format]">) {
  const { token, format } = await ctx.params;
  if (!isVideoFormat(format)) return errorJson("Not found", 404);
  const found = await getVideoWithOrder(token);
  if (!found || found.video.status !== "delivered" || isExpired(found.order)) return errorJson("Not found", 404);
  const out = found.video.outputs[format];
  if (!out) return errorJson("Not found", 404);
  const download = new URL(req.url).searchParams.get("download") === "1";
  return serveVideo(req, out.path, download ? videoFileName(found.order.recipient_name, format) : null);
}
