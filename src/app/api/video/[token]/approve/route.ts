import { after } from "next/server";
import { z } from "zod";
import { db, logEvent } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { alertOwner } from "@/lib/email";
import { isExpired } from "@/lib/songView";
import { PHOTO_MAX, PHOTO_MIN } from "@/lib/video/config";
import { getVideoWithOrder, type Video } from "@/lib/video/db";
import { runVideoJob } from "@/lib/video/job";
import { videoView } from "@/lib/video/view";

// The render runs after the response, inside this invocation (Vercel Pro allows up to 800 s).
export const maxDuration = 800;

// POST { order: [photo ids], take, captions }: the buyer approves the storyboard. Only the first
// approval of a storyboard starts a render (double-clicks and replays do nothing).
export async function POST(req: Request, ctx: RouteContext<"/api/video/[token]/approve">) {
  try {
    const { token } = await ctx.params;
    const parsed = z
      .object({ order: z.array(z.string()).min(PHOTO_MIN).max(PHOTO_MAX), take: z.number().int().min(0), captions: z.boolean() })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson(`Pick between ${PHOTO_MIN} and ${PHOTO_MAX} photos.`, 400);
    const found = await getVideoWithOrder(token);
    if (!found) return errorJson("Not found", 404);
    const { video, order } = found;
    if (isExpired(order)) return errorJson("This song's link has expired.", 410);
    const { order: ids, take, captions } = parsed.data;
    const ok = new Set(
      video.photos.filter((p) => video.analysis?.reviews.find((r) => r.id === p.id)?.safety === "ok").map((p) => p.id),
    );
    if (new Set(ids).size !== ids.length || ids.some((id) => !ok.has(id))) {
      return errorJson("Those photos don't match this video. Please refresh the page.", 400);
    }
    if (!order.takes[take]) return errorJson("Pick a take.", 400);

    const storyboard = { order: ids, take, captions };
    const rows = await db()<Video[]>`
      UPDATE videos SET status = 'queued', storyboard = ${db().json(storyboard as never)}, approved_at = now(), updated_at = now()
      WHERE id = ${video.id} AND status = 'storyboard'
      RETURNING *`;
    if (!rows[0]) return json(videoView(video, order)); // already approved
    await logEvent(order.id, "video_approved", { video: video.id, photos: ids.length, take, captions });
    after(async () => {
      try {
        await runVideoJob(video.id);
      } catch (e) {
        console.error("runVideoJob crashed", e);
        await alertOwner("Video job crashed", { video: video.id, error: String(e) });
      }
    });
    return json(videoView(rows[0], order));
  } catch (e) {
    return serverError(e, "video-approve");
  }
}
