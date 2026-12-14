import { db, logEvent } from "@/lib/db";
import { BRAND } from "@/lib/config";
import { adminAuthorized, adminChallenge } from "@/lib/adminAuth";
import { serveImage, serveVideo } from "@/lib/video/serve";
import { REJECT_REASONS, USE_PLACES } from "@/lib/reactions/config";
import { activeSigners, getTestimonial, testimonialsReady, type Testimonial } from "@/lib/reactions/db";
import { issueReward } from "@/lib/reactions/reward";
import { maxScope, SCOPE_LABEL, SCOPE_RANK, SCOPES, type Scope } from "@/lib/reactions/scope";

// Reactions and reviews, for Keith. Basic auth like the order log (any username, ADMIN_PASSWORD).
// GET  /api/admin/reactions                 -> HTML queue: held first, then pending, then the rest
// GET  /api/admin/reactions?csv=1           -> CSV download
// GET  /api/admin/reactions?file=<id>:video|poster|sheet
// POST /api/admin/reactions  action=approve|feature|reject|withdraw|use|unuse|reward&id=<id>

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type Row = Testimonial & { recipient_name: string; buyer_email: string; song_token: string };
type Use = { id: string; testimonial_id: string; used_at: Date; where: string; url: string | null; removed_at: Date | null };

export async function GET(req: Request) {
  if (!adminAuthorized(req)) return adminChallenge("reactions");
  if (!(await testimonialsReady())) return new Response("The testimonials table doesn't exist yet. Run the SQL from db/schema.sql in Neon.", { status: 200 });
  const url = new URL(req.url);
  const file = url.searchParams.get("file");
  if (file) return serveFile(req, file);

  const rows = await db()<Row[]>`
    SELECT t.*, o.recipient_name, o.buyer_email, o.token AS song_token
    FROM testimonials t JOIN orders o ON o.id = t.order_id
    WHERE t.status <> 'uploading'
    ORDER BY (t.status = 'held') DESC, (t.status = 'pending') DESC, t.created_at DESC LIMIT 500`;

  if (url.searchParams.get("csv") === "1") return csv(rows);

  const uses = rows.length
    ? await db()<Use[]>`SELECT * FROM testimonial_uses WHERE testimonial_id IN ${db()(rows.map((r) => r.id))} ORDER BY used_at`
    : [];
  const funnel = await db()<{ type: string; n: number }[]>`
    SELECT type, count(*)::int AS n FROM order_events
    WHERE type IN ('share_ask_shown', 'share_page_opened', 'upload_started', 'testimonial_submitted', 'consent_signed', 'reward_issued')
    GROUP BY type`;
  const f = Object.fromEntries(funnel.map((x) => [x.type, x.n]));
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const html = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Reactions and reviews</title>
<style>body{font:14px system-ui;margin:16px;max-width:1500px}table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
tr.held{background:#fff6d6}tr.rejected,tr.withdrawn{background:#eee}tr.approved{background:#effbef}.flag{color:#b00;font-weight:600}video{max-height:220px;max-width:220px;border-radius:6px;background:#000}img.sheet{height:120px}
form{display:inline}button,select,input{margin:2px 0;font-size:12px}.muted{color:#666}</style>
<h1>${esc(BRAND.name)} reactions and reviews</h1>
<p>${count("held")} held · ${count("pending")} pending · ${count("approved")} approved · ${rows.filter((r) => r.reward_issued_at).length} codes given · <a href="?csv=1">CSV</a> · <a href="/api/admin/orders">Order log</a></p>
<p class="muted">Funnel (all time): ask shown ${f.share_ask_shown ?? 0} · share page opened ${f.share_page_opened ?? 0} · uploads started ${f.upload_started ?? 0} · submitted ${f.testimonial_submitted ?? 0} · consents signed ${f.consent_signed ?? 0} · codes ${f.reward_issued ?? 0}</p>
<details><summary><b>Runbook</b></summary><ol>
<li><b>Approve</b> only what the consents allow: the buttons stop at what the uploader ticked and what every on-camera signer agreed to. Before approving a video for social or ads, check that every grown-up you can recognize in it signed (names are listed). Clips where anyone looks under 18 can't be approved.</li>
<li><b>Reject</b> only for a listed reason, the same for good and bad reviews (FTC 16 CFR 465.7). Never edit a review's words; trimming with "…" is the most allowed. Never AI-edit a reaction.</li>
<li><b>1 or 2 stars</b> email you as a support case. Reply to the buyer; don't reject it for being negative.</li>
<li><b>Record a use</b> every time you post or show one, so a withdrawal can be honored everywhere. <b>Withdraw</b> lists every use to take down.</li>
<li><b>Held by the frame check</b> (sexual, violent or hateful): look at the frames. If it is a false alarm, you can still approve it, and <i>Give code</i> sends it the free-song code if it qualifies otherwise (then email the buyer the code).</li>
<li><b>Possible child sexual abuse material</b> (<i>minor_sexual</i>): do <b>not</b> open, download, copy or forward anything. This page never shows it. Report it to NCMEC's CyberTipline at report.cybertip.org. The cleanup never deletes it (kept 1 year for the report, 18 U.S.C. 2258A(h)).</li>
</ol></details>
<table><tr><th>Created</th><th>Status</th><th>What</th><th>Content</th><th>Consent</th><th>Code</th><th>Uses</th><th>Actions</th></tr>
${rows.map((r) => row(r, uses.filter((u) => u.testimonial_id === r.id))).join("\n")}
</table>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function row(r: Row, uses: Use[]): string {
  const csam = r.safety?.safety === "minor_sexual";
  const stars = r.rating ? "⭐".repeat(r.rating) : "";
  let content = "";
  if (r.kind === "video") {
    if (csam) content = `<span class="flag">[hidden: minor_sexual]</span>`;
    else if (r.files_deleted_at) content = `<span class="muted">files deleted</span>`;
    else
      content = `<video controls preload="none" poster="?file=${esc(r.id)}:poster" src="?file=${esc(r.id)}:video"></video>
<br><a href="?file=${esc(r.id)}:sheet"><img class="sheet" src="?file=${esc(r.id)}:sheet" alt="frames"></a><br>${r.seconds ? `${Math.round(r.seconds)} s · ` : ""}${r.bytes ? `${(r.bytes / 1e6).toFixed(1)} MB` : ""}`;
  }
  const text = `${stars ? `${stars}<br>` : ""}${r.body ? esc(r.body) : ""}${r.display_name ? `<br>— <b>${esc(r.display_name)}</b>` : ""}${r.context_line ? `, ${esc(r.context_line)}` : ""}`;
  const sig = activeSigners(r);
  const consent = [
    r.rights_ok_at ? "rights ✓" : r.kind === "video" ? '<span class="flag">rights ✗</span>' : "",
    r.people_ok_at ? "people ✓" : "",
    r.marketing_ok_at ? `show: ${esc(r.marketing_scope)}` : "show: no",
    r.kind === "video" ? `signed: ${sig.length}${sig.length ? ` (${sig.map((s) => `${esc(s.name)}${s.scope === "site_social_ads" ? " +ads" : ""}`).join(", ")})` : ""}` : "",
    r.minors_present ? '<span class="flag">looks under 18</span>' : "",
    r.safety ? `frames: ${esc(r.safety.safety)}${r.safety.person_visible ? "" : ", no person"}` : "",
    `v${esc(r.consent_version)}`,
  ]
    .filter(Boolean)
    .join("<br>");
  const max = maxScope(r);
  const actions: string[] = [];
  if (!csam && ["pending", "held", "approved"].includes(r.status)) {
    if (max.scope) {
      for (const s of SCOPES) if (SCOPE_RANK[s] <= SCOPE_RANK[max.scope] && r.approved_scope !== s) actions.push(form(r.id, "approve", `Approve: ${SCOPE_LABEL[s]}`, { scope: s }));
    } else actions.push(`<span class="muted">Can't approve: ${esc(max.why)}</span>`);
  }
  if (r.status === "approved") actions.push(form(r.id, "feature", r.featured ? "Unfeature" : "Feature"));
  if (!["rejected", "withdrawn"].includes(r.status)) {
    actions.push(
      `<form method="post"><input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="action" value="reject"><select name="reason">${REJECT_REASONS.map((x) => `<option>${esc(x)}</option>`).join("")}</select><button>Reject</button></form>`,
    );
    actions.push(form(r.id, "withdraw", "Withdraw"));
  }
  if (r.kind === "video" && !r.reward_issued_at && !csam && r.status !== "withdrawn") actions.push(form(r.id, "reward", "Give code"));
  if (r.status === "approved")
    actions.push(
      `<form method="post"><input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="action" value="use"><select name="where">${USE_PLACES.map((x) => `<option>${esc(x)}</option>`).join("")}</select><input name="url" placeholder="link" size="14"><button>Record a use</button></form>`,
    );
  const useList = uses
    .map((u) => `${esc(u.where)}${u.url ? ` <a href="${esc(u.url)}">link</a>` : ""} ${u.removed_at ? "(removed)" : form(r.id, "unuse", "Mark removed", { use: u.id })}`)
    .join("<br>");
  return `<tr class="${esc(r.status)}">
<td>${esc(r.created_at.toISOString().slice(0, 16).replace("T", " "))}</td>
<td><b>${esc(r.status)}</b>${r.approved_scope ? `<br>${esc(SCOPE_LABEL[r.approved_scope])}` : ""}${r.featured ? "<br>★ featured" : ""}${r.held_reason ? `<div class="flag">${esc(r.held_reason)}</div>` : ""}${r.reject_reason ? `<br>${esc(r.reject_reason)}` : ""}</td>
<td>${esc(r.kind)} from ${esc(r.source)}<br>for ${esc(r.recipient_name)}<br>${esc(r.buyer_email)}<br><a href="${esc(BRAND.siteUrl)}/song/${esc(r.song_token)}">song</a></td>
<td>${content}${content && text ? "<br>" : ""}${text}</td>
<td>${consent}</td>
<td>${r.reward_code ? `<b>${esc(r.reward_code)}</b><br>${esc(r.reward_issued_at?.toISOString().slice(0, 10))}` : r.reward_note ? `<span class="muted">${esc(r.reward_note)}</span>` : ""}</td>
<td>${useList}</td>
<td>${actions.join("<br>")}</td></tr>`;
}

function form(id: string, action: string, label: string, extra: Record<string, string> = {}) {
  const hidden = Object.entries(extra)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  return `<form method="post"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="action" value="${esc(action)}">${hidden}<button>${esc(label)}</button></form>`;
}

async function serveFile(req: Request, spec: string): Promise<Response> {
  const [id, which] = spec.split(":");
  const t = await getTestimonial(id ?? "");
  if (!t || t.safety?.safety === "minor_sexual" || t.files_deleted_at) return new Response("Not found", { status: 404 });
  if (which === "video" && t.original_path) return serveVideo(req, t.original_path, null);
  if (which === "poster" && t.poster_path) return serveImage(t.poster_path);
  if (which === "sheet" && t.sheet_path) return serveImage(t.sheet_path);
  return new Response("Not found", { status: 404 });
}

function csv(rows: Row[]): Response {
  const cols = [
    "id", "created_at", "status", "kind", "source", "rating", "body", "display_name", "context_line", "recipient_name", "seconds",
    "marketing_scope", "approved_scope", "signers", "minors_present", "featured", "reward_code", "reward_issued_at", "reject_reason", "withdrawn_at", "consent_version",
  ];
  const val = (r: Row, c: string): unknown => {
    if (c === "signers") return activeSigners(r).length;
    const v = (r as Record<string, unknown>)[c];
    return v instanceof Date ? v.toISOString() : v ?? "";
  };
  const body = [cols.join(","), ...rows.map((r) => cols.map((c) => `"${String(val(r, c)).replace(/"/g, '""')}"`).join(","))].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="reactions.csv"', "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  if (!adminAuthorized(req)) return adminChallenge("reactions");
  const fd = await req.formData();
  const id = String(fd.get("id") ?? "");
  const action = String(fd.get("action") ?? "");
  const t = await getTestimonial(id);
  if (!t) return new Response("Not found", { status: 404 });
  const sql = db();
  const back = () => new Response(null, { status: 303, headers: { Location: "/api/admin/reactions" } });
  const refuse = (msg: string) => new Response(msg, { status: 403 });

  if (action === "approve") {
    const scope = String(fd.get("scope") ?? "") as Scope;
    if (!SCOPES.includes(scope)) return new Response("Bad scope", { status: 400 });
    if (!["pending", "held", "approved"].includes(t.status)) return refuse("Not allowed in this status");
    const max = maxScope(t);
    if (!max.scope || SCOPE_RANK[scope] > SCOPE_RANK[max.scope]) return refuse(`Not allowed: ${max.why || "beyond what was agreed"}`);
    await sql`UPDATE testimonials SET status = 'approved', approved_scope = ${scope}, held_reason = NULL, reviewed_at = now(), updated_at = now() WHERE id = ${t.id}`;
    await logEvent(t.order_id, "testimonial_approved", { testimonial: t.id, scope });
  } else if (action === "feature" && t.status === "approved") {
    await sql`UPDATE testimonials SET featured = NOT featured, updated_at = now() WHERE id = ${t.id}`;
  } else if (action === "reject" && !["rejected", "withdrawn"].includes(t.status)) {
    const reason = String(fd.get("reason") ?? "");
    if (!(REJECT_REASONS as readonly string[]).includes(reason)) return new Response("Pick a listed reason", { status: 400 });
    await sql`UPDATE testimonials SET status = 'rejected', reject_reason = ${reason}, featured = false, reviewed_at = now(), updated_at = now() WHERE id = ${t.id}`;
    await logEvent(t.order_id, "testimonial_rejected", { testimonial: t.id, reason });
  } else if (action === "withdraw" && t.status !== "withdrawn") {
    await sql`UPDATE testimonials SET status = 'withdrawn', withdrawn_at = now(), featured = false, updated_at = now() WHERE id = ${t.id}`;
    await logEvent(t.order_id, "testimonial_withdrawn", { testimonial: t.id, by: "admin" });
  } else if (action === "use" && t.status === "approved") {
    const where = String(fd.get("where") ?? "");
    if (!(USE_PLACES as readonly string[]).includes(where)) return new Response("Bad place", { status: 400 });
    const need: Scope = where === "ad" ? "site_social_ads" : where === "site" ? "site" : "site_social";
    if (!t.approved_scope || SCOPE_RANK[t.approved_scope] < SCOPE_RANK[need]) return refuse(`Approved for ${t.approved_scope ?? "nothing"}, not ${where}`);
    const link = String(fd.get("url") ?? "").trim().slice(0, 500) || null;
    await sql`INSERT INTO testimonial_uses (testimonial_id, "where", url) VALUES (${t.id}, ${where}, ${link})`;
  } else if (action === "unuse") {
    const use = String(fd.get("use") ?? "");
    if (/^[0-9a-f-]{36}$/.test(use)) await sql`UPDATE testimonial_uses SET removed_at = now() WHERE id = ${use} AND testimonial_id = ${t.id}`;
  } else if (action === "reward" && t.kind === "video" && !t.reward_issued_at && t.status !== "withdrawn") {
    const r = await issueReward(t, { safetyReviewed: true });
    if (!r.code) return new Response(`No code: ${r.note}`, { status: 409 });
  } else {
    return new Response("Not allowed", { status: 409 });
  }
  return back();
}
