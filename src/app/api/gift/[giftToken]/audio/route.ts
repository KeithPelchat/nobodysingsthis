import { getOrderByGiftToken, logEvent } from "@/lib/db";
import { errorJson } from "@/lib/http";
import { giftView } from "@/lib/songView";
import { readSong } from "@/lib/storage";

// GET: stream the ONE take the buyer chose for the gift. ?download=1 for an attachment.
export async function GET(req: Request, ctx: RouteContext<"/api/gift/[giftToken]/audio">) {
  const { giftToken } = await ctx.params;
  const order = await getOrderByGiftToken(giftToken);
  if (!order) return errorJson("Not found", 404);
  const view = giftView(order);
  if (view.status === "expired") return errorJson("This link has expired.", 410);
  if (view.status !== "ready") return errorJson("Not found", 404);

  const file = await readSong(order.takes[order.gift_take ?? 0].blobPath);
  if (!file) return errorJson("Not found", 404);

  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download) await logEvent(order.id, "gift_downloaded");
  const safeName =
    (order.lyrics?.title || `Song for ${order.recipient_name}`).replace(/[^A-Za-z0-9 _-]+/g, "").trim().slice(0, 60) ||
    "song";
  const headers: Record<string, string> = {
    "Content-Type": "audio/mpeg",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  };
  if (file.size) headers["Content-Length"] = String(file.size);
  if (download) headers["Content-Disposition"] = `attachment; filename="${safeName}.mp3"`;
  return new Response(file.stream, { headers });
}
