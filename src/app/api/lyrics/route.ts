import { z } from "zod";
import { clientIp, db, getOrderByToken, hashIp, logEvent, newToken, rateLimit, type Order } from "@/lib/db";
import { errorJson, json, serverError } from "@/lib/http";
import { EditedLyricsSchema, normalizeEdited, type SongBrief } from "@/lib/lyrics";
import { stripeClient } from "@/lib/stripe";
import { mockMode } from "@/lib/config";
import { moderate } from "@/lib/moderation";
import { cleanUtm, FIELD_LABELS, fieldErrors, OrderFormSchema } from "@/lib/orderForm";
import { publicDraft, lyricsFields, writeCheckedLyrics } from "@/lib/drafts";
import type { StyleKey } from "@/lib/config";

export const maxDuration = 60;

// POST: validate the form, run the content filter, create the draft and write the first lyrics.
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = OrderFormSchema.safeParse(body);
    if (!parsed.success) {
      return errorJson("Please fix the highlighted fields.", 400, { fields: fieldErrors(parsed.error) });
    }
    const f = parsed.data;
    const details = f.details.filter(Boolean);

    const ipKey = hashIp(clientIp(req));
    if (!(await rateLimit(`lyrics:${ipKey}`, 12, 3600))) {
      return errorJson("You've made a lot of songs in the last hour. Please try again a bit later.", 429);
    }

    const check = await moderate(
      {
        recipientName: f.recipientName,
        relationship: f.relationship,
        ...Object.fromEntries(details.map((d, i) => [`detail${i}`, d])),
      },
      FIELD_LABELS,
      { nameFields: ["recipientName"] },
    );
    if (!check.ok) {
      return errorJson(check.message, 422, { fields: { [check.field]: check.message }, blocked: check.category });
    }

    const brief: SongBrief = {
      recipientName: f.recipientName,
      relationship: f.relationship,
      occasion: f.occasion,
      tone: f.tone,
      style: f.style as StyleKey,
      voice: f.voice,
      details,
    };
    const lyrics = await writeCheckedLyrics(brief);
    if (!lyrics) {
      return errorJson("We couldn't write clean lyrics from those details. Try rewording them a little.", 422);
    }

    const token = newToken();
    const sql = db();
    const rows = await sql<Order[]>`
      INSERT INTO orders (token, status, recipient_name, relationship, occasion, tone, style, voice,
        details, buyer_email, utm, lyrics, lyrics_versions, lyrics_version)
      VALUES (${token}, 'draft', ${f.recipientName}, ${f.relationship}, ${f.occasion}, ${f.tone},
        ${f.style}, ${f.voice}, ${sql.json(details)}, ${f.buyerEmail.toLowerCase()},
        ${sql.json(cleanUtm(f.utm))}, ${sql.json(lyrics as never)}, ${sql.json([lyrics] as never)}, 0)
      RETURNING *`;
    await logEvent(rows[0].id, "draft_created", { utm: cleanUtm(f.utm) });
    return json(publicDraft(rows[0]));
  } catch (e) {
    return serverError(e, "lyrics POST");
  }
}

const EditSchema = z.object({ token: z.string(), lyrics: EditedLyricsSchema });

// PUT: save hand edits after running them through the content filter again.
export async function PUT(req: Request) {
  try {
    const parsed = EditSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return errorJson("Each line must be under 200 characters, and no section can be empty.", 400);
    const order = await getOrderByToken(parsed.data.token);
    if (!order) return errorJson("We couldn't find that song draft.", 404);
    if (order.status !== "draft" && order.status !== "checkout") {
      return errorJson("These lyrics are locked because the order is paid.", 409);
    }
    const lyrics = normalizeEdited(parsed.data.lyrics);
    if (!lyrics) return errorJson("No section can be empty.", 400);

    const check = await moderate(lyricsFields(lyrics), FIELD_LABELS);
    if (!check.ok) {
      return errorJson(check.message, 422, { fields: { [check.field]: check.message }, blocked: check.category });
    }
    const sql = db();
    // Editing reopens a draft. Expire any open Stripe page so the old lyrics can't be paid for.
    if (order.status === "checkout" && order.stripe_session_id && !mockMode()) {
      try {
        await stripeClient().checkout.sessions.expire(order.stripe_session_id);
      } catch {
        /* already expired */
      }
    }
    const rows = await sql<Order[]>`
      UPDATE orders SET lyrics = ${sql.json(lyrics as never)}, lyrics_edited = true, status = 'draft', updated_at = now(),
        lyrics_versions = CASE
          WHEN jsonb_array_length(lyrics_versions) > lyrics_version
            THEN jsonb_set(lyrics_versions, ARRAY[lyrics_version::text], ${sql.json(lyrics as never)})
          ELSE lyrics_versions END
      WHERE id = ${order.id} AND status IN ('draft', 'checkout')
      RETURNING *`;
    if (!rows[0]) return errorJson("These lyrics are locked because the order is paid.", 409);
    await logEvent(order.id, "lyrics_edited");
    return json(publicDraft(rows[0]));
  } catch (e) {
    return serverError(e, "lyrics PUT");
  }
}

// GET ?token=: resume a draft (for example after cancelling Stripe Checkout).
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const order = await getOrderByToken(token);
  if (!order) return errorJson("We couldn't find that song draft.", 404);
  return json(publicDraft(order));
}
