import { z } from "zod";
import { db, logEvent } from "@/lib/db";
import { alertOwner } from "@/lib/email";
import { errorJson, json, serverError } from "@/lib/http";
import { deleteFiles, deletePrefix } from "@/lib/storage";
import { checkFrames, checkText } from "@/lib/reactions/check";
import { getTestimonial, type Testimonial } from "@/lib/reactions/db";
import { processReaction, ReactionRejected, reactionUploadPattern } from "@/lib/reactions/process";
import { issueReward } from "@/lib/reactions/reward";
import { consentUrl, shareOrder } from "@/lib/reactions/share";

// Copying a 200 MB phone video (no re-encode), plus the frame check, fits well inside this.
export const maxDuration = 300;

// POST { id, pathname }: the browser finished uploading. Clean the file, check it, and give the
// order's free-song code if it qualifies. The original upload is always deleted.
export async function POST(req: Request, ctx: RouteContext<"/api/share/[via]/[token]/video/finish">) {
  let original: string | null = null;
  let rowId: string | null = null;
  try {
    const { via, token } = await ctx.params;
    const found = await shareOrder(via, token);
    if (!found) return errorJson("Not found", 404);
    const { order } = found;
    const parsed = z.object({ id: z.string(), pathname: z.string().max(200) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Bad request", 400);
    const t0 = await getTestimonial(parsed.data.id);
    if (!t0 || t0.order_id !== order.id || t0.status !== "uploading") return errorJson("Please start again.", 409);
    if (!reactionUploadPattern(t0.id).test(parsed.data.pathname)) return errorJson("Bad file name", 400);
    original = parsed.data.pathname;
    rowId = t0.id;

    let p;
    try {
      p = await processReaction(t0.id, original);
    } catch (e) {
      if (e instanceof ReactionRejected) {
        await db()`DELETE FROM testimonials WHERE id = ${t0.id} AND status = 'uploading'`;
        rowId = null;
        await deletePrefix(`reactions/${t0.id}/`);
        return errorJson(e.message, 400);
      }
      throw e;
    }
    const check = await checkFrames(order, p.sheetJpeg);
    const textHold = await checkText({ body: t0.body, display_name: t0.display_name, context_line: t0.context_line });
    const held = check.safety !== "ok" ? `Frame check: ${check.safety}` : textHold;
    const rows = await db()<Testimonial[]>`
      UPDATE testimonials SET status = ${held ? "held" : "pending"}, held_reason = ${held},
        original_path = ${p.path}, poster_path = ${p.poster}, sheet_path = ${p.sheet},
        seconds = ${p.seconds}, bytes = ${p.bytes}, w = ${p.w}, h = ${p.h},
        safety = ${db().json(check as never)}, minors_present = ${check.anyone_looks_under_18}, updated_at = now()
      WHERE id = ${t0.id} AND status = 'uploading'
      RETURNING *`;
    const t = rows[0];
    if (!t) {
      await deleteFiles([p.path, p.poster, p.sheet]);
      return errorJson("Please start again.", 409);
    }
    rowId = null; // kept from here on
    await logEvent(order.id, "testimonial_submitted", { testimonial: t.id, kind: "video", source: t.source, seconds: t.seconds, held: Boolean(held) });
    if (t.rating != null && t.rating <= 2) {
      await alertOwner(`${t.rating}-star review (with a video)`, { order: order.id, buyer: order.buyer_email, review: t.body ?? "", admin: "/api/admin/reactions" });
    }
    if (check.safety === "minor_sexual") {
      // Never shown, never auto-deleted (see the runbook on the admin page).
      await alertOwner("Reaction video held: possible child sexual abuse material", { testimonial: t.id, admin: "/api/admin/reactions" });
      return json({ code: null, note: "Thanks. Our team needs to look at this video.", held: true, consentUrl: null });
    }
    const reward = await issueReward(t);
    return json({ code: reward.code, note: reward.note, held: Boolean(held), consentUrl: t.consent_token ? consentUrl(t.consent_token) : null });
  } catch (e) {
    return serverError(e, "share-video-finish");
  } finally {
    // The original upload (with its location data) is never kept.
    if (original) await deleteFiles([original]).catch((e) => console.warn("could not delete reaction original", e));
    // A row that never got its video is removed so the uploader can try again.
    if (rowId) {
      const id = rowId;
      await db()`DELETE FROM testimonials WHERE id = ${id} AND status = 'uploading'`.catch(() => {});
      await deletePrefix(`reactions/${id}/`).catch(() => {});
    }
  }
}
