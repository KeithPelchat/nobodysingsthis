import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { clientIp, hashIp, rateLimit } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { blobStorageEnabled } from "@/lib/storage";
import { REACTION_MAX_BYTES, REACTION_TYPES } from "@/lib/reactions/config";
import { getTestimonial } from "@/lib/reactions/db";
import { reactionUploadPattern } from "@/lib/reactions/process";
import { shareOrder } from "@/lib/reactions/share";

// POST (Vercel Blob presigned upload protocol): lets the browser upload one reaction video
// straight to private storage, up to 200 MB, at a path under a row this share link started.
// Same pattern as photo video clips (no read-write token needed with OIDC).
export async function POST(req: Request, ctx: RouteContext<"/api/share/[via]/[token]/video/upload">) {
  const { via, token } = await ctx.params;
  if (!blobStorageEnabled()) return errorJson("Not found", 404);
  const found = await shareOrder(via, token);
  if (!found) return errorJson("Not found", 404);
  const body = (await req.json().catch(() => null)) as HandleUploadPresignedBody | null;
  if (!body || body.type !== "blob.generate-presigned-url") return errorJson("Bad request", 400);
  const ipKey = hashIp(clientIp(req));
  try {
    const res = await handleUploadPresigned({
      body,
      request: req,
      getSignedToken: async (pathname) => {
        const id = /^reactions\/([0-9a-f-]{36})\//.exec(pathname)?.[1] ?? "";
        const t = await getTestimonial(id);
        if (!t || t.order_id !== found.order.id || t.status !== "uploading") throw new Error("Please start again.");
        if (!reactionUploadPattern(t.id).test(pathname)) throw new Error("Bad file name");
        if (!(await rateLimit(`share-upload:${ipKey}`, 20, 3600))) throw new Error("Too many uploads. Please wait a few minutes.");
        const validUntil = Date.now() + 60 * 60_000;
        const allowedContentTypes = Object.values(REACTION_TYPES);
        return {
          token: await issueSignedToken({ pathname, operations: ["put"], allowedContentTypes, maximumSizeInBytes: REACTION_MAX_BYTES, validUntil }),
          urlOptions: { allowedContentTypes, maximumSizeInBytes: REACTION_MAX_BYTES, validUntil, addRandomSuffix: false, allowOverwrite: false },
        };
      },
    });
    return json(res);
  } catch (e) {
    const message = (e as Error)?.message || "Upload failed";
    console.warn("[share-upload]", message);
    return errorJson(message.length < 120 ? message : "Upload failed. Please try again.", 400);
  }
}
