import { errorJson } from "@/lib/http";
import { serveVideo } from "@/lib/video/serve";
import { getByConsentToken, reactionsLive } from "@/lib/reactions/db";

// GET: the reaction video, for the people in it to watch before they sign. Never one held for safety.
export async function GET(req: Request, ctx: RouteContext<"/api/consent/[consentToken]/video">) {
  const { consentToken } = await ctx.params;
  if (!(await reactionsLive())) return errorJson("Not found", 404);
  const t = await getByConsentToken(consentToken);
  if (!t || !t.original_path || t.files_deleted_at || t.safety?.safety !== "ok" || t.status === "rejected") return errorJson("Not found", 404);
  return serveVideo(req, t.original_path, null);
}
