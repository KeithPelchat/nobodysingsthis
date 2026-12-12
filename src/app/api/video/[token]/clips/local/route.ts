import { errorJson, json } from "@/lib/http";
import { blobStorageEnabled, saveLocalStream } from "@/lib/storage";
import { CLIP_MAX_BYTES, clipsEnabled } from "@/lib/video/config";
import { getVideoWithOrder } from "@/lib/video/db";
import { clipUploadPattern } from "@/lib/video/clips";

// PUT ?pathname=videos/<id>/uploads/<hex>.<ext> (body: the original clip). Local development
// only, standing in for the browser-to-Blob upload. Refused whenever Blob is in use (production).
export async function PUT(req: Request, ctx: RouteContext<"/api/video/[token]/clips/local">) {
  const { token } = await ctx.params;
  if (!clipsEnabled() || blobStorageEnabled()) return errorJson("Not found", 404);
  const found = await getVideoWithOrder(token);
  if (!found || found.video.status !== "paid") return errorJson("Not found", 404);
  const pathname = new URL(req.url).searchParams.get("pathname") ?? "";
  if (!clipUploadPattern(found.video.id).test(pathname)) return errorJson("Bad file name", 400);
  if (!req.body) return errorJson("No file", 400);
  try {
    await saveLocalStream(pathname, req.body, CLIP_MAX_BYTES);
  } catch {
    return errorJson("That video is too big (over 200 MB).", 413);
  }
  return json({ pathname });
}
