import { errorJson, json } from "@/lib/http";
import { getVideoWithOrder } from "@/lib/video/db";
import { videoView } from "@/lib/video/view";

// GET: polled by the video page.
export async function GET(_req: Request, ctx: RouteContext<"/api/video/[token]/status">) {
  const { token } = await ctx.params;
  const found = await getVideoWithOrder(token);
  if (!found) return errorJson("Not found", 404);
  return json(videoView(found.video, found.order));
}
