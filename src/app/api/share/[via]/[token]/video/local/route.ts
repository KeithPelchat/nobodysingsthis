import { errorJson, json } from "@/lib/http";
import { blobStorageEnabled, saveLocalStream } from "@/lib/storage";
import { REACTION_MAX_BYTES } from "@/lib/reactions/config";
import { getTestimonial } from "@/lib/reactions/db";
import { reactionUploadPattern } from "@/lib/reactions/process";
import { shareOrder } from "@/lib/reactions/share";

// PUT ?id=<row>&pathname=reactions/<row>/uploads/<hex>.<ext>. Local development only, standing in
// for the browser-to-Blob upload. Refused whenever Blob is in use (production).
export async function PUT(req: Request, ctx: RouteContext<"/api/share/[via]/[token]/video/local">) {
  const { via, token } = await ctx.params;
  if (blobStorageEnabled()) return errorJson("Not found", 404);
  const found = await shareOrder(via, token);
  if (!found) return errorJson("Not found", 404);
  const url = new URL(req.url);
  const t = await getTestimonial(url.searchParams.get("id") ?? "");
  const pathname = url.searchParams.get("pathname") ?? "";
  if (!t || t.order_id !== found.order.id || t.status !== "uploading") return errorJson("Please start again.", 409);
  if (!reactionUploadPattern(t.id).test(pathname)) return errorJson("Bad file name", 400);
  if (!req.body) return errorJson("No file", 400);
  try {
    await saveLocalStream(pathname, req.body, REACTION_MAX_BYTES);
  } catch {
    return errorJson("That video is too big (over 200 MB).", 413);
  }
  return json({ pathname });
}
