import { db, logEvent, rateLimit } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { deleteFiles } from "@/lib/storage";
import { PHOTO_MAX, PHOTO_UPLOAD_MAX_BYTES } from "@/lib/video/config";
import { getVideoWithOrder, type Video } from "@/lib/video/db";
import { PhotoRejected, storePhoto } from "@/lib/video/photos";
import { videoView } from "@/lib/video/view";

export const maxDuration = 60;

// POST (body: one JPEG/PNG/WebP, already shrunk in the browser): add a photo to a paid video.
export async function POST(req: Request, ctx: RouteContext<"/api/video/[token]/photos">) {
  try {
    const { token } = await ctx.params;
    const found = await getVideoWithOrder(token);
    if (!found) return errorJson("Not found", 404);
    const { video, order } = found;
    if (video.status !== "paid") return errorJson("Photos can't be changed right now.", 409);
    if (isExpired(order)) return errorJson("This song's link has expired.", 410);
    if (video.photos.length >= PHOTO_MAX) return errorJson(`That's the most we can use (${PHOTO_MAX} photos).`, 400);
    if (!(await rateLimit(`video-upload:${video.id}`, 120, 3600))) {
      return errorJson("Too many uploads at once. Please wait a few minutes.", 429);
    }
    const len = Number(req.headers.get("content-length") || "0");
    if (len > PHOTO_UPLOAD_MAX_BYTES) return errorJson("That photo is too big to upload. Please try again.", 413);
    const body = Buffer.from(await req.arrayBuffer());
    if (!body.length) return errorJson("No photo received.", 400);
    if (body.length > PHOTO_UPLOAD_MAX_BYTES) return errorJson("That photo is too big to upload. Please try again.", 413);

    let photo;
    try {
      photo = await storePhoto(video.id, body);
    } catch (e) {
      if (e instanceof PhotoRejected) return errorJson(e.message, 400);
      throw e;
    }
    // Append only while still uploading and under the cap (two tabs can't push past 30).
    const rows = await db()<Video[]>`
      UPDATE videos SET photos = photos || ${db().json([photo] as never)}::jsonb, updated_at = now()
      WHERE id = ${video.id} AND status = 'paid' AND jsonb_array_length(photos) < ${PHOTO_MAX}
      RETURNING *`;
    if (!rows[0]) {
      await deleteFiles([photo.path, photo.thumb]);
      return errorJson(`That's the most we can use (${PHOTO_MAX} photos).`, 400);
    }
    if (rows[0].photos.length === 1) await logEvent(order.id, "video_upload_started", { video: video.id });
    return json(videoView(rows[0], order));
  } catch (e) {
    return serverError(e, "video-photo-upload");
  }
}
