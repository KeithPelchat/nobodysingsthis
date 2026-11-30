import { db, logEvent, type Order } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { deleteSongs } from "@/lib/storage";
import { alertOwner } from "@/lib/email";
import { checkMusicBudget } from "@/lib/budget";

export const maxDuration = 60;

// Daily. On Vercel: vercel.json cron. On AWS: an EventBridge schedule calls this URL.
// Both send Authorization: Bearer $CRON_SECRET.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return errorJson("Unauthorized", 401);
  }
  const sql = db();

  // 1. Delete song files 30 days after delivery (links already stop working at expires_at).
  const expired = await sql<Order[]>`
    SELECT * FROM orders WHERE expires_at < now() AND files_deleted_at IS NULL LIMIT 200`;
  for (const o of expired) {
    await deleteSongs(o.takes.map((t) => t.blobPath));
    await sql`UPDATE orders SET files_deleted_at = now() WHERE id = ${o.id}`;
    await logEvent(o.id, "files_deleted");
  }

  // 2. A generation that has run for 15+ minutes died (function timeout). Fail it and alert.
  const stuck = await sql<Order[]>`
    UPDATE orders SET
      status = CASE WHEN jsonb_array_length(takes) > 0 THEN 'delivered' ELSE 'failed' END,
      last_error = 'Generation timed out', generating_since = NULL, updated_at = now()
    WHERE status = 'generating' AND generating_since < now() - interval '15 minutes'
    RETURNING *`;
  for (const o of stuck) {
    await logEvent(o.id, "stuck_generation");
    await alertOwner("Order stuck while generating", { order: o.id, buyer: o.buyer_email, now: o.status });
  }

  // 3. Paid but never started (e.g. crash between webhook and generation).
  const unstarted = await sql<Order[]>`
    SELECT * FROM orders WHERE status = 'paid' AND paid_at < now() - interval '15 minutes'`;
  for (const o of unstarted) {
    await alertOwner("Paid order never started generating", { order: o.id, buyer: o.buyer_email });
  }

  // 4. Remove abandoned drafts older than 30 days (store only what an order needs).
  const drafts = await sql`DELETE FROM orders WHERE status IN ('draft', 'checkout') AND created_at < now() - interval '30 days'`;
  await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '2 days'`;

  const budget = await checkMusicBudget().catch(() => null);
  return json({
    filesDeleted: expired.length,
    stuck: stuck.length,
    unstarted: unstarted.length,
    draftsDeleted: drafts.count,
    budget,
  });
}
