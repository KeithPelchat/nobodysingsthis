import { db, type Lyrics, type Order } from "@/lib/db";
import { adminAuthorized, adminChallenge } from "@/lib/adminAuth";
import { lyricsToText } from "@/lib/lyrics";
import { BRAND, STYLES, type StyleKey } from "@/lib/config";

// Song inputs vs. lyrics, for improving the lyric writer. Password-protected like the order log.
// GET /api/admin/inputs           -> every draft and order: what the buyer typed and what happened
// GET /api/admin/inputs?csv=1     -> the same, plus every lyric version, as a spreadsheet
// GET /api/admin/inputs?id=<id>   -> one order: inputs, every lyric version, and its event history
// Unpaid drafts are deleted after 30 days by the daily cleanup, so they appear here for 30 days.

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function outcome(o: Order): string {
  if (o.status === "draft" || o.status === "checkout") return o.status === "checkout" ? "opened checkout, not paid" : "not paid";
  if (o.status === "refunded") return "refunded";
  if (o.status === "failed") return "failed";
  return o.reroll_used ? "paid, re-rolled" : "paid";
}

function versionsOf(o: Order): Lyrics[] {
  return o.lyrics_versions?.length ? o.lyrics_versions : o.lyrics ? [o.lyrics] : [];
}

const STYLE = `<style>body{font:14px system-ui;margin:16px;max-width:1400px}table{border-collapse:collapse;font-size:12px}
td,th{border:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}td.d{min-width:260px}
tr.paid{background:#effaf0}tr.refunded,tr.failed{background:#fee}.v{display:inline-block;vertical-align:top;width:340px;margin:0 12px 12px 0;
padding:8px;border:1px solid #ccc;border-radius:8px;white-space:pre-wrap;font-size:13px}.v.used{border:2px solid #1a7f37}</style>`;

export async function GET(req: Request) {
  if (!adminAuthorized(req)) return adminChallenge("inputs");
  const url = new URL(req.url);
  const sql = db();

  const id = url.searchParams.get("id");
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Bad id", { status: 400 });
    const o = (await sql<Order[]>`SELECT * FROM orders WHERE id = ${id}`)[0];
    if (!o) return new Response("Not found", { status: 404 });
    const events = await sql<{ at: Date; type: string }[]>`
      SELECT at, type FROM order_events WHERE order_id = ${id} ORDER BY at`;
    const breakLabel = STYLES[o.style as StyleKey]?.breakLabel ?? "Instrumental";
    const versions = versionsOf(o);
    const html = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Inputs ${esc(o.recipient_name)}</title>${STYLE}
<p><a href="?">← All inputs</a></p>
<h1>Song for ${esc(o.recipient_name)} · ${esc(outcome(o))}</h1>
<table>
<tr><th>Created</th><td>${esc(o.created_at.toISOString())}</td></tr>
<tr><th>Recipient</th><td>${esc(o.recipient_name)}</td></tr>
<tr><th>Who they are</th><td>${esc(o.relationship)}</td></tr>
<tr><th>Occasion</th><td>${esc(o.occasion)}</td></tr>
<tr><th>Tone</th><td>${esc(o.tone)}</td></tr>
<tr><th>Style / voice</th><td>${esc(STYLES[o.style as StyleKey]?.label ?? o.style)} / ${esc(o.voice)}</td></tr>
<tr><th>Details</th><td>${o.details.length ? o.details.map((d, i) => `${i + 1}. ${esc(d)}`).join("<br>") : "(none)"}</td></tr>
<tr><th>Rewrites used</th><td>${o.lyrics_regens}</td></tr>
<tr><th>Hand-edited</th><td>${o.lyrics_edited ? "yes" : "no"}</td></tr>
</table>
<h2>Lyric versions (${versions.length}; the green one is in use)</h2>
${versions.map((l, i) => `<div class="v${i === (o.lyrics_versions?.length ? o.lyrics_version : 0) ? " used" : ""}"><strong>Version ${i + 1}</strong>\n${esc(lyricsToText(l, breakLabel))}</div>`).join("")}
<h2>What happened</h2>
<ol>${events.map((e) => `<li>${esc(e.at.toISOString())} · ${esc(e.type)}</li>`).join("")}</ol>`;
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }

  const orders = await sql<Order[]>`SELECT * FROM orders ORDER BY created_at DESC LIMIT 1000`;
  const rows = orders.map((o) => ({
    created: o.created_at.toISOString(),
    outcome: outcome(o),
    recipient: o.recipient_name,
    relationship: o.relationship,
    occasion: o.occasion,
    tone: o.tone,
    style: `${o.style}/${o.voice}`,
    details: o.details.join(" | "),
    rewrites: o.lyrics_regens,
    versions: versionsOf(o).length,
    version_used: (o.lyrics_versions?.length ? o.lyrics_version : 0) + 1,
    hand_edited: o.lyrics_edited ? "yes" : "no",
    title: o.lyrics?.title ?? "",
    id: o.id,
  }));

  if (url.searchParams.get("csv") === "1") {
    const full = rows.map((r, i) => ({
      ...r,
      lyrics_used: orders[i].lyrics ? lyricsToText(orders[i].lyrics!) : "",
      all_versions_json: JSON.stringify(versionsOf(orders[i])),
    }));
    const cols = Object.keys(full[0] ?? { created: "" });
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.join(","), ...full.map((r) => cols.map((c) => cell((r as Record<string, unknown>)[c])).join(","))].join("\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="song-inputs.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  const paid = orders.filter((o) => o.paid_at).length;
  const cols = Object.keys(rows[0] ?? {}).filter((c) => c !== "id");
  const html = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Song inputs</title>${STYLE}
<h1>${esc(BRAND.name)} song inputs</h1>
<p>${orders.length} drafts and orders · ${paid} paid (${orders.length ? Math.round((100 * paid) / orders.length) : 0}%) ·
<a href="?csv=1">CSV with full lyrics</a> · <a href="/api/admin/orders">Order log</a> · Unpaid drafts are deleted after 30 days.</p>
<table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}<th></th></tr>
${rows
  .map(
    (r, i) =>
      `<tr class="${orders[i].paid_at ? (orders[i].status === "refunded" || orders[i].status === "failed" ? orders[i].status : "paid") : ""}">${cols
        .map((c) => `<td${c === "details" ? ' class="d"' : ""}>${esc((r as Record<string, unknown>)[c])}</td>`)
        .join("")}<td><a href="?id=${esc(r.id)}">lyrics</a></td></tr>`,
  )
  .join("\n")}
</table>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
