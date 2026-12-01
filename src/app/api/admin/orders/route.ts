import { timingSafeEqual } from "node:crypto";
import { db, type Order } from "@/lib/db";

type Row = Order & { pack_total: number | null; pack_used: number | null; pack_voided: Date | null };
import { BRAND } from "@/lib/config";

// The order log (PRD 9). Password-protected with HTTP Basic auth: any username, ADMIN_PASSWORD.
// GET /api/admin/orders          -> HTML table
// GET /api/admin/orders?csv=1    -> CSV download

function authorized(req: Request): boolean {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw || pw.length < 12) return false;
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  const decoded = Buffer.from(h.slice(6), "base64").toString();
  const given = Buffer.from(decoded.slice(decoded.indexOf(":") + 1));
  const want = Buffer.from(pw);
  return given.length === want.length && timingSafeEqual(given, want);
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function GET(req: Request) {
  if (!authorized(req)) {
    return new Response("Authentication required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="orders"', "Cache-Control": "no-store" },
    });
  }
  const url = new URL(req.url);
  const showDrafts = url.searchParams.get("drafts") === "1";
  const orders = await db()<Row[]>`
    SELECT o.*, p.songs_total AS pack_total, p.songs_used AS pack_used, p.voided_at AS pack_voided
    FROM orders o LEFT JOIN song_packs p ON p.id = o.pack_id
    WHERE ${showDrafts ? db()`true` : db()`o.status NOT IN ('draft', 'checkout')`}
    ORDER BY o.created_at DESC LIMIT 500`;

  const rows = orders.map((o) => ({
    created: o.created_at.toISOString(),
    paid: o.paid_at?.toISOString() ?? "",
    status: o.status,
    recipient: o.recipient_name,
    buyer: o.buyer_email,
    style: `${o.style}/${o.voice}`,
    utm_source: o.utm?.utm_source ?? "",
    utm_campaign: o.utm?.utm_campaign ?? "",
    utm_content: o.utm?.utm_content ?? "",
    amount: o.amount_cents != null ? (o.amount_cents / 100).toFixed(2) : "",
    pack: o.pack_total
      ? `${o.pack_total}-pack (${o.pack_used}/${o.pack_total} used${o.pack_voided ? ", refunded" : ""})`
      : "",
    generations: o.generations_used,
    reroll: o.reroll_used ? "yes" : "no",
    takes: o.takes.length,
    music_sec: Math.round(o.music_ms_used / 1000),
    api_calls: o.attempts,
    error: o.last_error ?? "",
    link: `${BRAND.siteUrl}/song/${o.token}`,
    stripe_pi: o.stripe_payment_intent ?? "",
  }));

  if (url.searchParams.get("csv") === "1") {
    const cols = Object.keys(rows[0] ?? { created: "" });
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => `"${String((r as Record<string, unknown>)[c]).replace(/"/g, '""')}"`).join(","))].join("\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": 'attachment; filename="orders.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  const paid = orders.filter((o) => o.paid_at);
  const revenue = paid.filter((o) => o.status !== "refunded").reduce((s, o) => s + (o.amount_cents || 0), 0);
  const cols = Object.keys(rows[0] ?? {});
  const html = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Orders</title>
<style>body{font:14px system-ui;margin:16px}table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #ddd;padding:4px 6px;text-align:left;white-space:nowrap}tr.failed{background:#fee}tr.refunded{background:#eee}</style>
<h1>${esc(BRAND.name)} orders</h1>
<p>${paid.length} paid · $${(revenue / 100).toFixed(2)} kept · ${orders.filter((o) => o.status === "failed").length} failed ·
<a href="?csv=1">CSV</a> · <a href="?drafts=${showDrafts ? 0 : 1}">${showDrafts ? "Hide" : "Show"} unpaid drafts</a></p>
<table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>
${rows.map((r, i) => `<tr class="${esc(orders[i].status)}">${cols.map((c) => `<td>${c === "link" ? `<a href="${esc(r.link)}">open</a>` : esc((r as Record<string, unknown>)[c])}</td>`).join("")}</tr>`).join("\n")}
</table>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
