import { getOrderByToken, logEvent } from "@/lib/db";
import { errorJson } from "@/lib/http";
import { isExpired } from "@/lib/songView";
import { readSong } from "@/lib/storage";

// GET: stream one take. Checks the token and the 30-day expiry on every request.
export async function GET(req: Request, ctx: RouteContext<"/api/song/[token]/audio/[n]">) {
  const { token, n } = await ctx.params;
  const order = await getOrderByToken(token);
  if (!order) return errorJson("Not found", 404);
  if (isExpired(order)) return errorJson("This link has expired.", 410);
  const idx = Number(n);
  const take = Number.isInteger(idx) ? order.takes[idx] : undefined;
  if (!take) return errorJson("Not found", 404);

  const file = await readSong(take.blobPath);
  if (!file) return errorJson("Not found", 404);

  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download) await logEvent(order.id, "downloaded", { take: idx });
  const safeName = (order.lyrics?.title || `Song for ${order.recipient_name}`)
    .replace(/[^A-Za-z0-9 _-]+/g, "")
    .trim()
    .slice(0, 60) || "song";
  const headers: Record<string, string> = {
    "Content-Type": "audio/mpeg",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  };
  if (file.size) headers["Content-Length"] = String(file.size);
  if (download) headers["Content-Disposition"] = `attachment; filename="${safeName} - take ${idx + 1}.mp3"`;
  return new Response(file.stream, { headers });
}
