import { z } from "zod";
import { db, getOrderByToken, logEvent, type Order } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { briefFromOrder, publicDraft, writeCheckedLyrics } from "@/lib/drafts";
import { MAX_LYRIC_REGENS } from "@/lib/config";

export const maxDuration = 60;

// POST { token }: write a fresh version. Max 3 per draft, enforced in the database.
export async function POST(req: Request) {
  try {
    const parsed = z.object({ token: z.string() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Missing draft.", 400);
    const order = await getOrderByToken(parsed.data.token);
    if (!order) return errorJson("We couldn't find that song draft.", 404);

    const sql = db();
    // Claim a regeneration first so parallel clicks can't exceed the limit.
    const claimed = await sql<Order[]>`
      UPDATE orders SET lyrics_regens = lyrics_regens + 1, updated_at = now()
      WHERE id = ${order.id} AND lyrics_regens < ${MAX_LYRIC_REGENS} AND status IN ('draft', 'checkout')
      RETURNING *`;
    if (!claimed[0]) {
      if (order.status !== "draft" && order.status !== "checkout") {
        return errorJson("These lyrics are locked because the order is paid.", 409);
      }
      return errorJson(
        `You've used all ${MAX_LYRIC_REGENS} rewrites. You can still edit the lyrics by hand.`,
        429,
        { regensLeft: 0 },
      );
    }

    let lyrics;
    try {
      lyrics = await writeCheckedLyrics(briefFromOrder(order), order.lyrics ?? undefined);
    } catch (e) {
      await sql`UPDATE orders SET lyrics_regens = lyrics_regens - 1 WHERE id = ${order.id} AND lyrics_regens > 0`;
      throw e;
    }
    if (!lyrics) {
      await sql`UPDATE orders SET lyrics_regens = lyrics_regens - 1 WHERE id = ${order.id} AND lyrics_regens > 0`;
      return errorJson("We couldn't write a clean new version. Try editing the lyrics by hand.", 422);
    }
    const rows = await sql<Order[]>`
      UPDATE orders SET lyrics = ${sql.json(lyrics as never)}, lyrics_edited = false, status = 'draft', updated_at = now(),
        lyrics_versions = (CASE WHEN jsonb_array_length(lyrics_versions) = 0 AND lyrics IS NOT NULL
            THEN jsonb_build_array(lyrics) ELSE lyrics_versions END) || jsonb_build_array(${sql.json(lyrics as never)}::jsonb),
        lyrics_version = CASE WHEN jsonb_array_length(lyrics_versions) = 0 AND lyrics IS NOT NULL
            THEN 1 ELSE jsonb_array_length(lyrics_versions) END
      WHERE id = ${order.id} AND status IN ('draft', 'checkout')
      RETURNING *`;
    if (!rows[0]) return errorJson("These lyrics are locked because the order is paid.", 409);
    await logEvent(order.id, "lyrics_regenerated", { n: rows[0].lyrics_regens });
    return json(publicDraft(rows[0]));
  } catch (e) {
    return serverError(e, "lyrics regenerate");
  }
}
