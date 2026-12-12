import { db, logEvent, type Order } from "@/lib/db";
import { errorJson, json } from "@/lib/http";
import { deleteSongs } from "@/lib/storage";
import { alertOwner } from "@/lib/email";
import { checkMusicBudget } from "@/lib/budget";
import { deleteFiles, deletePrefix } from "@/lib/storage";
import { videoBlobPaths, videosReady, type Video } from "@/lib/video/db";

export const maxDuration = 60;

// Daily (vercel.json). Vercel sends Authorization: Bearer $CRON_SECRET.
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

  // 3b. Photo videos: delete photos and videos with the song (30 days after it was made). A video
  //     held as possible child abuse material is kept for the report and flagged to Keith instead.
  const hasVideos = await videosReady();
  const videoGone = hasVideos
    ? await sql<Video[]>`
        SELECT v.* FROM videos v JOIN orders o ON o.id = v.order_id
        WHERE v.files_deleted_at IS NULL AND jsonb_array_length(v.photos) > 0
          AND (o.expires_at < now() OR o.files_deleted_at IS NOT NULL OR v.status = 'refunded' AND v.updated_at < now() - interval '30 days')
        LIMIT 200`
    : [];
  let videosDeleted = 0;
  for (const v of videoGone) {
    // Kept for a CyberTipline report (see the runbook on /api/admin/videos). Never auto-deleted.
    if ((v.analysis?.reviews ?? []).some((r) => r.safety === "minor_sexual")) continue;
    await deleteFiles(videoBlobPaths(v));
    await deletePrefix(`videos/${v.id}/uploads/`); // any clip original left by a dropped upload
    await sql`UPDATE videos SET files_deleted_at = now() WHERE id = ${v.id}`;
    await logEvent(v.order_id, "video_files_deleted", { video: v.id });
    videosDeleted++;
  }

  // 3c. A render or photo check that died (function timeout) without moving on.
  const stuckVideos = hasVideos
    ? await sql<Video[]>`
        UPDATE videos SET status = CASE WHEN status = 'analyzing' THEN 'paid' ELSE 'failed' END,
          last_error = COALESCE(last_error, 'Timed out'), rendering_since = NULL, updated_at = now()
        WHERE (status = 'rendering' AND rendering_since < now() - interval '30 minutes')
           OR (status = 'analyzing' AND updated_at < now() - interval '15 minutes')
           OR (status = 'queued' AND updated_at < now() - interval '30 minutes')
        RETURNING *`
    : [];
  for (const v of stuckVideos) {
    await logEvent(v.order_id, "video_stuck", { video: v.id, now: v.status });
    if (v.status === "failed") await alertOwner("Photo video stuck while rendering", { video: v.id, admin: "/api/admin/videos" });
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
    videosDeleted,
    stuckVideos: stuckVideos.length,
    budget,
  });
}
