import { z } from "zod";
import { clientIp, db, hashIp, logEvent, newToken, rateLimit } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { CONSENT_VERSION, CONTEXT_MAX_CHARS, MAX_VIDEOS_PER_ORDER, NAME_MAX_CHARS, REACTION_MAX_BYTES, REVIEW_MAX_CHARS } from "@/lib/reactions/config";
import type { SubjectConsent } from "@/lib/reactions/db";
import { shareOrder, uploadMode } from "@/lib/reactions/share";

const Body = z.object({
  displayName: z.string().trim().min(1).max(NAME_MAX_CHARS),
  rating: z.number().int().min(1).max(5).optional(),
  body: z.string().trim().max(REVIEW_MAX_CHARS).optional().default(""),
  context: z.string().trim().max(CONTEXT_MAX_CHARS).optional().default(""),
  rightsOk: z.literal(true),
  peopleOk: z.literal(true),
  siteOk: z.boolean(),
  adsOk: z.boolean(),
  /** "I'm in this video": the uploader signs for themselves, like the consent link. */
  signName: z.string().trim().max(80).optional().default(""),
  adult: z.boolean().optional(),
});

// POST: start a reaction video upload. Records the uploader's answers first (the exact boxes
// ticked, with the consent wording's version), then tells the browser where to upload.
export async function POST(req: Request, ctx: RouteContext<"/api/share/[via]/[token]/video">) {
  try {
    const { via, token } = await ctx.params;
    const found = await shareOrder(via, token);
    if (!found) return errorJson("Not found", 404);
    const { order, source } = found;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Please fill in your name and tick the required boxes.", 400);
    const b = parsed.data;
    if (source === "recipient" && b.adult !== true) return errorJson("Ask a parent to share it.", 403);
    const ip = clientIp(req);
    if (!(await rateLimit(`share-video:${hashIp(ip)}`, 10, 3600))) return errorJson("Too many tries. Please wait a few minutes.", 429);
    const [{ n }] = await db()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM testimonials WHERE order_id = ${order.id} AND kind = 'video' AND status <> 'uploading'`;
    if (n >= MAX_VIDEOS_PER_ORDER) return errorJson("Thanks! We already have plenty of videos from this song.", 429);

    const now = new Date();
    const scope = b.siteOk ? (b.adsOk ? "site_social_ads" : "site_social") : null;
    const signers: SubjectConsent[] =
      b.signName.length >= 2 && scope
        ? [{ name: b.signName, signed_at: now.toISOString(), ip_hash: hashIp(ip), scope, consent_version: CONSENT_VERSION }]
        : [];
    const rows = await db()<{ id: string }[]>`
      INSERT INTO testimonials (order_id, kind, source, status, rating, body, display_name, context_line,
        rights_ok_at, people_ok_at, marketing_ok_at, marketing_scope, consent_version, consent_ip_hash, consent_token, subject_consents)
      VALUES (${order.id}, 'video', ${source}, 'uploading', ${b.rating ?? null}, ${b.body || null}, ${b.displayName}, ${b.context || null},
        ${now}, ${now}, ${b.siteOk ? now : null}, ${scope}, ${CONSENT_VERSION}, ${hashIp(ip)}, ${newToken()},
        ${db().json(signers as never)})
      RETURNING id`;
    const id = rows[0].id;
    await logEvent(order.id, "upload_started", { testimonial: id, source });
    return json({ id, prefix: `reactions/${id}/uploads/`, upload: uploadMode(), maxBytes: REACTION_MAX_BYTES });
  } catch (e) {
    return serverError(e, "share-video-start");
  }
}
