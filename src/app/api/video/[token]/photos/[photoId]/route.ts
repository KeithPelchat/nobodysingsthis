import { db } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { deleteFiles, readFileRange } from "@/lib/storage";
import { isExpired } from "@/lib/songView";
import { getVideoWithOrder, type Video } from "@/lib/video/db";
import { videoView } from "@/lib/video/view";

// GET: a photo's small preview (only to the holder of the video link, never a flagged photo).
export async function GET(_req: Request, ctx: RouteContext<"/api/video/[token]/photos/[photoId]">) {
  const { token, photoId } = await ctx.params;
  const found = await getVideoWithOrder(token);
  if (!found || isExpired(found.order)) return errorJson("Not found", 404);
  const photo = found.video.photos.find((p) => p.id === photoId);
  const review = found.video.analysis?.reviews.find((r) => r.id === photoId);
  if (!photo || (review && review.safety !== "ok")) return errorJson("Not found", 404);
  const file = await readFileRange(photo.thumb);
  if (!file) return errorJson("Not found", 404);
  return new Response(file.stream, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}

// DELETE: remove a photo or clip while still uploading.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/video/[token]/photos/[photoId]">) {
  try {
    const { token, photoId } = await ctx.params;
    const found = await getVideoWithOrder(token);
    if (!found) return errorJson("Not found", 404);
    const photo = found.video.photos.find((p) => p.id === photoId);
    if (!photo) return json(videoView(found.video, found.order));
    const rows = await db()<Video[]>`
      UPDATE videos SET photos = COALESCE((
          SELECT jsonb_agg(p ORDER BY i) FROM jsonb_array_elements(photos) WITH ORDINALITY AS t(p, i)
          WHERE p->>'id' <> ${photoId}), '[]'::jsonb),
        updated_at = now()
      WHERE id = ${found.video.id} AND status = 'paid'
      RETURNING *`;
    if (!rows[0]) return errorJson("Photos can't be changed right now.", 409);
    await deleteFiles([photo.path, photo.thumb, ...(photo.sheet ? [photo.sheet] : [])]);
    return json(videoView(rows[0], found.order));
  } catch (e) {
    return serverError(e, "video-photo-delete");
  }
}
