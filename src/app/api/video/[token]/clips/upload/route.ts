import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { errorJson, json } from "@/lib/http";
import { rateLimit } from "@/lib/db";
import { isExpired } from "@/lib/songView";
import { blobStorageEnabled } from "@/lib/storage";
import { CLIP_MAX, CLIP_MAX_BYTES, CLIP_TYPES, clipsEnabled, PHOTO_MAX } from "@/lib/video/config";
import { getVideoWithOrder } from "@/lib/video/db";
import { clipCount, clipUploadPattern } from "@/lib/video/clips";

// POST (Vercel Blob presigned upload protocol): lets the buyer's browser upload one original
// clip straight to private storage, at a path under this video, up to 200 MB. Works with the
// project's normal Blob connection (OIDC); no read-write token needed. We don't use the
// upload-completed callback: the browser calls /clips next, which checks and processes the file.
export async function POST(req: Request, ctx: RouteContext<"/api/video/[token]/clips/upload">) {
  const { token } = await ctx.params;
  if (!clipsEnabled() || !blobStorageEnabled()) return errorJson("Not found", 404);
  const body = (await req.json().catch(() => null)) as HandleUploadPresignedBody | null;
  if (!body || body.type !== "blob.generate-presigned-url") return errorJson("Bad request", 400);
  try {
    const res = await handleUploadPresigned({
      body,
      request: req,
      getSignedToken: async (pathname) => {
        const found = await getVideoWithOrder(token);
        if (!found) throw new Error("Not found");
        const { video, order } = found;
        if (video.status !== "paid") throw new Error("Videos can't be added right now.");
        if (isExpired(order)) throw new Error("This song's link has expired.");
        if (video.photos.length >= PHOTO_MAX) throw new Error(`That's the most we can use (${PHOTO_MAX}).`);
        if (clipCount(video.photos) >= CLIP_MAX) throw new Error(`That's the most videos we can use (${CLIP_MAX}).`);
        if (!clipUploadPattern(video.id).test(pathname)) throw new Error("Bad file name");
        if (!(await rateLimit(`video-clip-upload:${video.id}`, 30, 3600))) throw new Error("Too many uploads. Please wait a few minutes.");
        const validUntil = Date.now() + 60 * 60_000;
        const allowedContentTypes = Object.values(CLIP_TYPES);
        return {
          token: await issueSignedToken({
            pathname,
            operations: ["put"],
            allowedContentTypes,
            maximumSizeInBytes: CLIP_MAX_BYTES,
            validUntil,
          }),
          urlOptions: { allowedContentTypes, maximumSizeInBytes: CLIP_MAX_BYTES, validUntil, addRandomSuffix: false, allowOverwrite: false },
        };
      },
    });
    return json(res);
  } catch (e) {
    const message = (e as Error)?.message || "Upload failed";
    console.warn("[video-clip-upload]", message);
    return errorJson(message.length < 120 ? message : "Upload failed. Please try again.", 400);
  }
}
