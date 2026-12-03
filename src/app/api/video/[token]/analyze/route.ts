import { z } from "zod";
import { db, logEvent, rateLimit } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { ClaudeRefusal } from "@/lib/claude";
import { alertOwner } from "@/lib/email";
import { BRAND } from "@/lib/config";
import { isExpired } from "@/lib/songView";
import { PHOTO_MIN } from "@/lib/video/config";
import { getVideoWithOrder, type Video } from "@/lib/video/db";
import { reviewPhotos } from "@/lib/video/photos";
import { videoView } from "@/lib/video/view";

export const maxDuration = 300;

// POST { rightsOk: true, adOptIn }: the buyer is done uploading. Claude checks the photos and
// proposes an order; a flagged photo holds the video for Keith instead of showing a storyboard.
export async function POST(req: Request, ctx: RouteContext<"/api/video/[token]/analyze">) {
  try {
    const { token } = await ctx.params;
    const parsed = z.object({ rightsOk: z.literal(true), adOptIn: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Please tick the box to confirm you can use these photos.", 400);
    const found = await getVideoWithOrder(token);
    if (!found) return errorJson("Not found", 404);
    const { video, order } = found;
    if (isExpired(order)) return errorJson("This song's link has expired.", 410);
    if (video.photos.length < PHOTO_MIN) return errorJson(`Please add at least ${PHOTO_MIN} photos.`, 400);
    if (!(await rateLimit(`video-analyze:${video.id}`, 6, 3600))) {
      return errorJson("Too many tries. Please wait a few minutes.", 429);
    }
    const claimed = await db()<Video[]>`
      UPDATE videos SET status = 'analyzing', rights_ok_at = now(), ad_optin = ${parsed.data.adOptIn}, updated_at = now()
      WHERE id = ${video.id} AND status = 'paid' RETURNING *`;
    if (!claimed[0]) return json(videoView(video, order)); // already moving
    const v = claimed[0];

    let analysis;
    try {
      analysis = await reviewPhotos(order, v);
    } catch (e) {
      if (e instanceof ClaudeRefusal) {
        await db()`UPDATE videos SET status = 'held', held_reason = 'Photo check declined to review these photos', updated_at = now() WHERE id = ${v.id}`;
        await logEvent(order.id, "video_held", { video: v.id, reason: "photo_check_refusal" });
        await alertOwner("Video held: the photo check declined to look at the photos", {
          video: v.id,
          order: order.id,
          review: `${BRAND.siteUrl}/api/admin/videos`,
        });
        const again = await getVideoWithOrder(token);
        return json(videoView(again!.video, order));
      }
      await db()`UPDATE videos SET status = 'paid', updated_at = now() WHERE id = ${v.id} AND status = 'analyzing'`;
      console.error("photo review failed", e);
      return errorJson("We couldn't check your photos just now. Please try again in a minute.", 503);
    }

    const flagged = analysis.reviews.filter((r) => r.safety !== "ok");
    if (flagged.length) {
      const reason = `Photo check flagged ${flagged.length} photo(s): ${[...new Set(flagged.map((f) => f.safety))].join(", ")}`;
      await db()`
        UPDATE videos SET status = 'held', held_reason = ${reason}, analysis = ${db().json(analysis as never)}, updated_at = now()
        WHERE id = ${v.id}`;
      await logEvent(order.id, "video_held", { video: v.id, reason: "photo_flagged", flags: flagged.map((f) => f.safety) });
      await alertOwner("Video held: a photo was flagged", {
        video: v.id,
        order: order.id,
        flags: flagged.map((f) => f.safety).join(", "),
        note: flagged.some((f) => f.safety === "minor_sexual")
          ? "POSSIBLE CSAM. Do not open, download or forward the photo. Follow the runbook on the admin page."
          : "Review on the admin page.",
        review: `${BRAND.siteUrl}/api/admin/videos`,
      });
    } else {
      await db()`
        UPDATE videos SET status = 'storyboard', analysis = ${db().json(analysis as never)},
          storyboard = NULL, updated_at = now()
        WHERE id = ${v.id}`;
      await logEvent(order.id, "video_storyboard", { video: v.id, photos: v.photos.length, model: analysis.model });
    }
    const again = await getVideoWithOrder(token);
    return json(videoView(again!.video, order));
  } catch (e) {
    return serverError(e, "video-analyze");
  }
}
