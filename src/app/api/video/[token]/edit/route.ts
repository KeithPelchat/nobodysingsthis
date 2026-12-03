import { db } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { getVideoWithOrder, type Video } from "@/lib/video/db";
import { videoView } from "@/lib/video/view";

// POST: from the storyboard, go back to adding or removing photos (the check runs again after).
export async function POST(_req: Request, ctx: RouteContext<"/api/video/[token]/edit">) {
  try {
    const { token } = await ctx.params;
    const found = await getVideoWithOrder(token);
    if (!found) return errorJson("Not found", 404);
    const rows = await db()<Video[]>`
      UPDATE videos SET status = 'paid', analysis = NULL, storyboard = NULL, updated_at = now()
      WHERE id = ${found.video.id} AND status = 'storyboard' RETURNING *`;
    return json(videoView(rows[0] ?? found.video, found.order));
  } catch (e) {
    return serverError(e, "video-edit");
  }
}
