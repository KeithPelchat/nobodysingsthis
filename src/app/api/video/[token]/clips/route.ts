import { z } from "zod";
import { db, logEvent, rateLimit } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { deleteFiles } from "@/lib/storage";
import { CLIP_MAX, clipsEnabled, PHOTO_MAX } from "@/lib/video/config";
import { getVideoWithOrder, type Video } from "@/lib/video/db";
import { ClipRejected, clipCount, clipUploadPattern, processClip } from "@/lib/video/clips";
import { videoView } from "@/lib/video/view";

// A 4K iPhone clip takes about 40 to 60 seconds to prepare on one CPU.
export const maxDuration = 300;

// POST { pathname }: the browser finished uploading an original clip. Keep its first 10 seconds
// (muted, no metadata), add it to the video's items, and delete the original.
export async function POST(req: Request, ctx: RouteContext<"/api/video/[token]/clips">) {
  let original: string | null = null;
  try {
    const { token } = await ctx.params;
    if (!clipsEnabled()) return errorJson("Not found", 404);
    const parsed = z.object({ pathname: z.string().max(200) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Bad request", 400);
    const found = await getVideoWithOrder(token);
    if (!found) return errorJson("Not found", 404);
    const { video, order } = found;
    if (!clipUploadPattern(video.id).test(parsed.data.pathname)) return errorJson("Bad file name", 400);
    original = parsed.data.pathname;
    if (video.status !== "paid") return errorJson("Videos can't be added right now.", 409);
    if (isExpired(order)) return errorJson("This song's link has expired.", 410);
    if (video.photos.length >= PHOTO_MAX) return errorJson(`That's the most we can use (${PHOTO_MAX}).`, 400);
    if (clipCount(video.photos) >= CLIP_MAX) return errorJson(`That's the most videos we can use (${CLIP_MAX}).`, 400);
    if (!(await rateLimit(`video-clip:${video.id}`, 30, 3600))) {
      return errorJson("Too many uploads at once. Please wait a few minutes.", 429);
    }

    let clip;
    try {
      clip = await processClip(video.id, original);
    } catch (e) {
      if (e instanceof ClipRejected) return errorJson(e.message, 400);
      throw e;
    }
    // Append only while still uploading and under both caps (two tabs can't push past them).
    const rows = await db()<Video[]>`
      UPDATE videos SET photos = photos || ${db().json([clip] as never)}::jsonb, updated_at = now()
      WHERE id = ${video.id} AND status = 'paid' AND jsonb_array_length(photos) < ${PHOTO_MAX}
        AND (SELECT count(*) FROM jsonb_array_elements(photos) e WHERE e->>'kind' = 'clip') < ${CLIP_MAX}
      RETURNING *`;
    if (!rows[0]) {
      await deleteFiles([clip.path, clip.thumb, clip.sheet!]);
      return errorJson(`That's the most we can use (${PHOTO_MAX} items, ${CLIP_MAX} videos).`, 400);
    }
    await logEvent(order.id, "video_clip_added", { video: video.id, seconds: clip.seconds });
    if (rows[0].photos.length === 1) await logEvent(order.id, "video_upload_started", { video: video.id });
    return json(videoView(rows[0], order));
  } catch (e) {
    return serverError(e, "video-clip");
  } finally {
    // The buyer's original (with its sound and location data) is never kept.
    if (original) await deleteFiles([original]).catch((e) => console.warn("could not delete clip original", e));
  }
}
