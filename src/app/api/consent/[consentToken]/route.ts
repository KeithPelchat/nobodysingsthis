import { z } from "zod";
import { clientIp, db, hashIp, logEvent, rateLimit } from "@/lib/db";
import { alertOwner } from "@/lib/email";
import { errorJson, json, serverError } from "@/lib/http";
import { CONSENT_VERSION } from "@/lib/reactions/config";
import { getByConsentToken, reactionsLive, type SubjectConsent, type Testimonial } from "@/lib/reactions/db";

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("sign"),
    name: z.string().trim().min(2).max(80),
    adult: z.literal(true),
    siteOk: z.literal(true),
    adsOk: z.boolean(),
  }),
  z.object({ action: z.literal("withdraw"), name: z.string().trim().min(2).max(80) }),
]);

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// POST: someone in a reaction video signs (or withdraws) consent for us to show it.
// Several people can sign the same link. Withdrawing stops all use of the video.
export async function POST(req: Request, ctx: RouteContext<"/api/consent/[consentToken]">) {
  try {
    const { consentToken } = await ctx.params;
    if (!(await reactionsLive())) return errorJson("Not found", 404);
    const t = await getByConsentToken(consentToken);
    if (!t || t.kind !== "video" || t.files_deleted_at || ["uploading", "rejected"].includes(t.status)) return errorJson("Not found", 404);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Type your name and tick the boxes to sign.", 400);
    const ip = hashIp(clientIp(req));
    if (!(await rateLimit(`consent:${ip}`, 20, 3600))) return errorJson("Too many tries. Please wait a few minutes.", 429);
    const b = parsed.data;

    if (b.action === "sign") {
      if (t.status === "withdrawn") return errorJson("This video was withdrawn, so it won't be used.", 409);
      const entry: SubjectConsent = {
        name: b.name,
        signed_at: new Date().toISOString(),
        ip_hash: ip,
        scope: b.adsOk ? "site_social_ads" : "site_social",
        consent_version: CONSENT_VERSION,
      };
      await db()`UPDATE testimonials SET subject_consents = subject_consents || ${db().json([entry] as never)}::jsonb, updated_at = now() WHERE id = ${t.id}`;
      await logEvent(t.order_id, "consent_signed", { testimonial: t.id, scope: entry.scope });
      return json({ ok: true });
    }

    // Withdraw: mark their signature (by name) and stop all use of the video.
    const at = new Date().toISOString();
    const signers = t.subject_consents.map((s) => (!s.withdrawn_at && norm(s.name) === norm(b.name) ? { ...s, withdrawn_at: at } : s));
    const rows = await db()<Testimonial[]>`
      UPDATE testimonials SET subject_consents = ${db().json(signers as never)}, status = 'withdrawn', withdrawn_at = COALESCE(withdrawn_at, now()),
        featured = false, updated_at = now()
      WHERE id = ${t.id} RETURNING *`;
    await logEvent(t.order_id, "consent_withdrawn", { testimonial: t.id });
    const uses = await db()<{ where: string; url: string | null }[]>`
      SELECT "where", url FROM testimonial_uses WHERE testimonial_id = ${t.id} AND removed_at IS NULL`;
    await alertOwner("Reaction video withdrawn: take it down", {
      testimonial: rows[0]?.id ?? t.id,
      uses: uses.length ? uses.map((u) => `${u.where} ${u.url ?? ""}`.trim()).join("; ") : "none recorded",
      admin: "/api/admin/reactions",
    });
    return json({ ok: true, withdrawn: true });
  } catch (e) {
    return serverError(e, "consent");
  }
}
