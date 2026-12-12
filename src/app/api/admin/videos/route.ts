import { db, logEvent, type Order } from "@/lib/db";
import { BRAND } from "@/lib/config";
import { adminAuthorized, adminChallenge } from "@/lib/adminAuth";
import { readFileRange } from "@/lib/storage";
import { VIDEO_MAX_ATTEMPTS } from "@/lib/video/config";
import type { Video } from "@/lib/video/db";
import { kickVideoJob, mask } from "@/lib/video/job";

// Photo video orders, for Keith. Basic auth like the order log (any username, ADMIN_PASSWORD).
// GET  /api/admin/videos                      -> HTML table, held videos first
// GET  /api/admin/videos?photo=<video>:<id>   -> a photo preview (never one flagged minor_sexual)
// POST /api/admin/videos  action=release|retry|rerender&id=<video>

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type Row = Video & { recipient_name: string; buyer_email: string; song_token: string; expires_at: Date | null };

export async function GET(req: Request) {
  if (!adminAuthorized(req)) return adminChallenge("videos");
  const url = new URL(req.url);
  const photo = url.searchParams.get("photo");
  if (photo) return photoPreview(photo);

  const rows = await db()<Row[]>`
    SELECT v.*, o.recipient_name, o.buyer_email, o.token AS song_token, o.expires_at
    FROM videos v JOIN orders o ON o.id = v.order_id
    WHERE v.status <> 'checkout'
    ORDER BY (v.status = 'held') DESC, (v.status = 'failed') DESC, v.created_at DESC LIMIT 300`;

  const sold = rows.filter((r) => r.paid_at);
  const kept = sold.filter((r) => r.status !== "refunded").reduce((s, r) => s + (r.amount_cents || 0), 0);
  const body = rows.map((r) => row(r)).join("\n");
  const html = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Photo videos</title>
<style>body{font:14px system-ui;margin:16px;max-width:1400px}table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
tr.held{background:#fff6d6}tr.failed{background:#fee}tr.refunded{background:#eee}img{height:72px;margin:2px;border-radius:4px}.flag{color:#b00;font-weight:600}
details{max-width:520px}form{display:inline}button{margin:2px 0}</style>
<h1>${esc(BRAND.name)} photo videos</h1>
<p>${sold.length} sold · $${(kept / 100).toFixed(2)} kept · ${rows.filter((r) => r.status === "held").length} held · ${rows.filter((r) => r.status === "failed").length} failed · <a href="/api/admin/orders">Order log</a></p>
<details><summary><b>Runbook for held videos</b></summary>
<ol>
<li><b>Transcript hold</b> (a word in the take that is not in the lyrics): open the song link, listen near the time shown. If it is fine, press <i>Release</i> and the video renders without the check. If it is not fine, refund the video in Stripe (and the song if you want), then email the buyer.</li>
<li><b>Photo hold</b> (sexual, violent or hateful): look at the flagged preview. If it is a false alarm, press <i>Release</i>; the buyer then sees the storyboard on their video page (email them that it's ready to approve). If it is real, refund in Stripe and email the buyer.</li>
<li><b>Possible child sexual abuse material</b> (flag <i>minor_sexual</i>): do <b>not</b> open, download, copy or forward anything. This page never shows those previews. Report it to NCMEC's CyberTipline at report.cybertip.org, and refund the order. A report counts as a request to preserve its contents for 1 year (18 U.S.C. 2258A(h)), so the daily cleanup never deletes a video with this flag; remove its files by hand after that year. Do not release it.</li>
</ol></details>
<table><tr><th>Created</th><th>Status</th><th>For / buyer</th><th>Photos</th><th>Paid</th><th>Tries</th><th>Notes</th><th>Actions</th></tr>
${body}
</table>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function row(r: Row): string {
  const reviews = new Map((r.analysis?.reviews ?? []).map((x) => [x.id, x]));
  const csam = (r.analysis?.reviews ?? []).some((x) => x.safety === "minor_sexual");
  const photos = r.photos
    .map((p) => {
      const rv = reviews.get(p.id);
      if (rv?.safety === "minor_sexual") return `<span class="flag">[hidden: minor_sexual]</span>`;
      const flag = rv && rv.safety !== "ok" ? `<span class="flag">${esc(rv.safety)}${p.kind === "clip" ? " (video clip, 4 frames)" : ""}</span>` : "";
      return r.status === "held" && rv && rv.safety !== "ok"
        ? `${flag}<a href="?photo=${esc(r.id)}:${esc(p.id)}"><img src="?photo=${esc(r.id)}:${esc(p.id)}" alt=""></a>`
        : "";
    })
    .join("");
  const timing = r.timing as { flags?: { term: string; at: number; heard: string }[]; transcript?: { t: number; text: string }[]; totalSeconds?: number } | null;
  const flags = (timing?.flags ?? []).map((f) => `<div class="flag">"${esc(mask(f.term))}" near ${f.at}s</div>`).join("");
  const transcript = timing?.transcript
    ? `<details><summary>Transcript (every 4 s)</summary>${timing.transcript.map((t) => `${t.t}s: ${esc(maskAll(t.text, timing.flags ?? []))}`).join("<br>")}</details>`
    : "";
  const actions: string[] = [];
  if (r.status === "held" && !csam) actions.push(form(r.id, "release", "Release"));
  if (r.status === "failed" && r.render_attempts < VIDEO_MAX_ATTEMPTS) actions.push(form(r.id, "retry", "Retry render"));
  if (r.status === "delivered" && r.render_attempts < VIDEO_MAX_ATTEMPTS && !r.files_deleted_at)
    actions.push(form(r.id, "rerender", "Re-render"));
  return `<tr class="${esc(r.status)}">
<td>${esc(r.created_at.toISOString().slice(0, 16).replace("T", " "))}</td>
<td><b>${esc(r.status)}</b>${r.ad_optin ? "<br>ad opt-in ✓" : ""}</td>
<td>${esc(r.recipient_name)}<br>${esc(r.buyer_email)}<br><a href="${esc(BRAND.siteUrl)}/song/${esc(r.song_token)}">song</a> · <a href="${esc(BRAND.siteUrl)}/video/${esc(r.token)}">video page</a></td>
<td>${r.photos.length}${r.photos.some((p) => p.kind === "clip") ? ` (${r.photos.filter((p) => p.kind === "clip").length} clips)` : ""}${photos ? `<br>${photos}` : ""}</td>
<td>${r.amount_cents != null ? `$${(r.amount_cents / 100).toFixed(2)}` : ""}<br>${esc(r.stripe_payment_intent ?? "")}</td>
<td>${r.render_attempts}${timing?.totalSeconds ? `<br>${timing.totalSeconds}s` : ""}</td>
<td>${esc(r.held_reason ?? "")}${flags}${r.last_error ? `<div class="flag">${esc(r.last_error.slice(0, 300))}</div>` : ""}${transcript}</td>
<td>${actions.join("<br>")}</td></tr>`;
}

function maskAll(text: string, flags: { term: string }[]) {
  let out = text;
  for (const f of flags) out = out.replace(new RegExp(`\\b${f.term.replace(/[^a-z]/gi, "")}\\b`, "gi"), mask(f.term));
  return out;
}

function form(id: string, action: string, label: string) {
  return `<form method="post"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="action" value="${esc(action)}"><button>${esc(label)}</button></form>`;
}

async function photoPreview(spec: string): Promise<Response> {
  const [videoId, photoId] = spec.split(":");
  if (!/^[0-9a-f-]{36}$/.test(videoId ?? "")) return new Response("Not found", { status: 404 });
  const rows = await db()<Video[]>`SELECT * FROM videos WHERE id = ${videoId}`;
  const v = rows[0];
  const p = v?.photos.find((x) => x.id === photoId);
  const rv = v?.analysis?.reviews.find((x) => x.id === photoId);
  if (!v || !p || rv?.safety === "minor_sexual") return new Response("Not found", { status: 404 });
  // A clip shows its sheet of frames: that is what the photo check looked at.
  const file = await readFileRange(p.sheet ?? p.thumb);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.stream, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  if (!adminAuthorized(req)) return adminChallenge("videos");
  const form = await req.formData();
  const id = String(form.get("id") ?? "");
  const action = String(form.get("action") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Bad request", { status: 400 });
  const rows = await db()<Video[]>`SELECT * FROM videos WHERE id = ${id}`;
  const v = rows[0];
  if (!v) return new Response("Not found", { status: 404 });
  const order = (await db()<Order[]>`SELECT * FROM orders WHERE id = ${v.order_id}`)[0];

  if (action === "release" && v.status === "held") {
    if ((v.analysis?.reviews ?? []).some((x) => x.safety === "minor_sexual")) return new Response("Not allowed", { status: 403 });
    if (v.storyboard) {
      // Transcript hold: render without stopping at the check again.
      await db()`UPDATE videos SET status = 'queued', release_checks = true, held_reason = NULL, updated_at = now() WHERE id = ${id} AND status = 'held'`;
      await logEvent(order?.id ?? null, "video_released", { video: id, by: "admin" });
      await kickVideoJob(id);
    } else {
      // Photo hold, false alarm: clear the flags and let the buyer approve the storyboard.
      const analysis = v.analysis
        ? {
            ...v.analysis,
            reviews: v.analysis.reviews.map((x) => ({ ...x, safety: "ok" as const })),
            order: [...v.analysis.order, ...v.analysis.reviews.filter((x) => x.safety !== "ok").map((x) => x.id)],
          }
        : {
            reviews: v.photos.map((p) => ({ id: p.id, safety: "ok" as const, quality: "ok" as const, focus: [0.5, 0.45] as [number, number], about: "" })),
            order: v.photos.map((p) => p.id),
            model: "admin-release",
            at: new Date().toISOString(),
          };
      await db()`UPDATE videos SET status = 'storyboard', analysis = ${db().json(analysis as never)}, held_reason = NULL, updated_at = now() WHERE id = ${id} AND status = 'held'`;
      await logEvent(order?.id ?? null, "video_released", { video: id, by: "admin", to: "storyboard" });
    }
  } else if (action === "rerender" && v.status === "delivered" && v.render_attempts < VIDEO_MAX_ATTEMPTS && !v.files_deleted_at) {
    // Make a delivered video again (after a render fix). Its checks were already passed or released.
    await db()`UPDATE videos SET status = 'queued', release_checks = true, updated_at = now() WHERE id = ${id} AND status = 'delivered'`;
    await logEvent(order?.id ?? null, "video_rerender", { video: id, by: "admin" });
    await kickVideoJob(id);
  } else if (action === "retry" && v.status === "failed" && v.render_attempts < VIDEO_MAX_ATTEMPTS) {
    await db()`UPDATE videos SET status = 'queued', updated_at = now() WHERE id = ${id} AND status = 'failed'`;
    await logEvent(order?.id ?? null, "video_retry", { video: id, by: "admin" });
    await kickVideoJob(id);
  }
  return new Response(null, { status: 303, headers: { Location: "/api/admin/videos" } });
}
