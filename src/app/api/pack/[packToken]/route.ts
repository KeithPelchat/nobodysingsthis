import { getPackByToken, packSongsLeft } from "@/lib/db";
import { errorJson, json } from "@/lib/http";

// GET: how many songs are left in a pack. The create page uses this to offer "use a pack song".
export async function GET(_req: Request, ctx: RouteContext<"/api/pack/[packToken]">) {
  const { packToken } = await ctx.params;
  const pack = await getPackByToken(packToken);
  if (!pack) return errorJson("Not found", 404);
  return json({ left: packSongsLeft(pack), total: pack.songs_total, email: pack.buyer_email });
}
