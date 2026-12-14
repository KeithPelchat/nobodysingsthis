import { z } from "zod";
import { clientIp, db, hashIp, logEvent, rateLimit } from "@/lib/db";
import { alertOwner } from "@/lib/email";
import { errorJson, json, serverError } from "@/lib/http";
import { checkText } from "@/lib/reactions/check";
import { CONSENT_VERSION, CONTEXT_MAX_CHARS, MAX_TEXTS_PER_ORDER, NAME_MAX_CHARS, REVIEW_MAX_CHARS } from "@/lib/reactions/config";
import { shareOrder } from "@/lib/reactions/share";

const Body = z.object({
  kind: z.enum(["review", "thank_you"]),
  rating: z.number().int().min(1).max(5).optional(),
  body: z.string().trim().max(REVIEW_MAX_CHARS),
  displayName: z.string().trim().max(NAME_MAX_CHARS).optional().default(""),
  context: z.string().trim().max(CONTEXT_MAX_CHARS).optional().default(""),
  siteOk: z.boolean().optional().default(false),
  adsOk: z.boolean().optional().default(false),
  adult: z.boolean().optional(),
});

// POST: a written review, or (recipient only) a thank-you note to the person who sent the song.
// Written reviews never earn a code (Keith, Dec 14).
export async function POST(req: Request, ctx: RouteContext<"/api/share/[via]/[token]/text">) {
  try {
    const { via, token } = await ctx.params;
    const found = await shareOrder(via, token);
    if (!found) return errorJson("Not found", 404);
    const { order, source } = found;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Please check the form and try again.", 400);
    const b = parsed.data;
    // COPPA: we collect from adults only. Under-18 recipients are asked to have a parent share.
    if (source === "recipient" && b.adult !== true) return errorJson("Ask a parent to share it.", 403);
    if (b.kind === "thank_you" && source !== "recipient") return errorJson("Thank-you notes come from the gift page.", 400);
    if (b.kind === "review") {
      if (!b.rating) return errorJson("Pick a star rating.", 400);
      if (b.body.length < 2) return errorJson("Write a few words.", 400);
      if (!b.displayName) return errorJson("Add the name to show with it, like Sarah K.", 400);
      if (!b.siteOk) return errorJson("Tick the box so we can show your review.", 400);
    } else if (b.body.length < 2) {
      return errorJson("Write a few words.", 400);
    }
    const ip = clientIp(req);
    if (!(await rateLimit(`share-text:${hashIp(ip)}`, 10, 3600))) return errorJson("Too many tries. Please wait a few minutes.", 429);
    const [{ n }] = await db()<{ n: number }[]>`SELECT count(*)::int AS n FROM testimonials WHERE order_id = ${order.id} AND kind <> 'video'`;
    if (n >= MAX_TEXTS_PER_ORDER) return errorJson("Thanks! We already have plenty from this song.", 429);

    const held = await checkText({ body: b.body, display_name: b.displayName, context_line: b.context });
    const marketing = b.siteOk;
    const rows = await db()<{ id: string }[]>`
      INSERT INTO testimonials (order_id, kind, source, status, rating, body, display_name, context_line, held_reason,
        marketing_ok_at, marketing_scope, consent_version, consent_ip_hash)
      VALUES (${order.id}, ${b.kind}, ${source}, ${held ? "held" : "pending"}, ${b.kind === "review" ? b.rating! : null},
        ${b.body}, ${b.displayName || null}, ${b.context || null}, ${held},
        ${marketing ? new Date() : null}, ${marketing ? (b.adsOk ? "site_social_ads" : "site_social") : null},
        ${CONSENT_VERSION}, ${hashIp(ip)})
      RETURNING id`;
    await logEvent(order.id, "testimonial_submitted", { testimonial: rows[0].id, kind: b.kind, source, rating: b.rating ?? null, held: Boolean(held) });
    if (b.kind === "review" && b.rating! <= 2) {
      await alertOwner(`${b.rating}-star review`, { order: order.id, buyer: order.buyer_email, from: source, rating: b.rating, review: b.body, admin: "/api/admin/reactions" });
    }
    return json({ ok: true, id: rows[0].id });
  } catch (e) {
    return serverError(e, "share-text");
  }
}
