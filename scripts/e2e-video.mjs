// End-to-end test of the photo video add-on, against a running server in MOCK_EXTERNAL=1 mode
// with VIDEO_ADDON=1. The render itself is mocked here (no Sandbox); the real render engine is
// tested separately with video/engine/job.py.
// Usage: BASE=http://localhost:3000 DATABASE_URL=... STRIPE_WEBHOOK_SECRET=... CRON_SECRET=... ADMIN_PASSWORD=... node scripts/e2e-video.mjs
import Stripe from "stripe";
import postgres from "postgres";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const stripe = new Stripe("sk_test_dummy");
const WH = process.env.STRIPE_WEBHOOK_SECRET;
const ADMIN = { authorization: "Basic " + Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString("base64") };

const results = [];
function check(ac, name, ok, detail = "") {
  results.push({ ac, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${ac}  ${name}${detail ? `  (${detail})` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tok = () => randomBytes(32).toString("base64url");
async function api(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}
const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
const outbox = () =>
  existsSync(".data/outbox.jsonl") ? readFileSync(".data/outbox.jsonl", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const video = async (orderId) => (await sql`SELECT * FROM videos WHERE order_id = ${orderId}`)[0];
const events = async (orderId, type) => (await sql`SELECT count(*)::int AS n FROM order_events WHERE order_id = ${orderId} AND type = ${type}`)[0].n;

async function sendEvent(type, object) {
  const payload = JSON.stringify({ id: `evt_${randomBytes(6).toString("hex")}`, object: "event", type, data: { object } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: WH });
  const res = await fetch(`${BASE}/api/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": header }, body: payload });
  return res.status;
}
const videoSession = (v, over = {}) => ({
  id: v.stripe_session_id,
  object: "checkout.session",
  payment_status: "paid",
  amount_total: 2900,
  amount_subtotal: 2900,
  currency: "usd",
  total_details: { amount_discount: 0 },
  metadata: { kind: "video", video_id: v.id, order_id: v.order_id },
  client_reference_id: v.id,
  payment_intent: `pi_video_${v.id.slice(0, 8)}`,
  ...over,
});

/** A delivered song order, made directly in the database with a tiny MP3 on local disk. */
async function deliveredOrder(name) {
  const id = (await sql`SELECT gen_random_uuid() AS id`)[0].id;
  mkdirSync(`.data/songs/${id}`, { recursive: true });
  writeFileSync(`.data/songs/${id}/take.mp3`, Buffer.alloc(2000, 1));
  const lyrics = {
    title: `${name}'s Song`,
    verse1: ["Line one of the verse", "Line two of the verse", "Line three", "Line four"],
    preChorus: ["Pre line one", "Pre line two"],
    chorus: ["Chorus one", "Chorus two", "Chorus three", "Chorus four", "Chorus five", "Chorus six"],
    verse2: ["Verse two one", "Verse two two", "Verse two three", "Verse two four"],
    outro: ["Spoken one.", "Spoken two."],
  };
  const takes = [{ round: 1, index: 0, blobPath: `songs/${id}/take.mp3`, durationMs: 140000, createdAt: new Date().toISOString() }];
  const token = tok();
  await sql`
    INSERT INTO orders (id, token, status, recipient_name, relationship, occasion, tone, style, voice, buyer_email,
      lyrics, takes, paid_at, delivered_at, expires_at, generations_used, amount_cents)
    VALUES (${id}, ${token}, 'delivered', ${name}, 'my dog', 'Birthday', 'Playful', 'country', 'male', 'buyer@example.test',
      ${sql.json(lyrics)}, ${sql.json(takes)}, now(), now(), now() + interval '30 days', 1, 2900)`;
  return { id, token };
}
const jpeg = (w, h, seed) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: (seed * 40) % 255, g: (seed * 90) % 255, b: (seed * 20) % 255 } } })
    .jpeg({ quality: 85 })
    .toBuffer();
const upload = (vtoken, buf, type = "image/jpeg") => api(`/api/video/${vtoken}/photos`, { method: "POST", headers: { "Content-Type": type }, body: buf });

// ---------- Happy path ----------
const A = await deliveredOrder("Biscuit");
{
  const s = await api(`/api/song/${A.token}/status`);
  check("V1", "Delivered song offers the $29 photo video", s.data?.video?.offer === true && s.data.video.price === "$29");
}
let v;
{
  const r = await post(`/api/song/${A.token}/video/checkout`);
  v = await video(A.id);
  check("V2", "Checkout opens for a delivered song (mock Stripe)", r.status === 200 && r.data?.url?.includes(`/video/${v.token}`) && v.status === "checkout");
  const up = await upload(v.token, await jpeg(1600, 1200, 1));
  check("V3", "Upload page is locked before payment", up.status === 409);
}
{
  await sendEvent("checkout.session.completed", videoSession(v, { amount_total: 1900, amount_subtotal: 1900 }));
  await sendEvent("checkout.session.completed", videoSession(v, { amount_total: 100, total_details: { amount_discount: 0 } }));
  await sendEvent("checkout.session.completed", videoSession(v, { payment_status: "unpaid", amount_total: 0, total_details: { amount_discount: 2900 } }));
  await sendEvent("checkout.session.completed", videoSession(v, { currency: "eur" }));
  const still = await video(A.id);
  check("V4", "Wrong price, a low amount with no matching discount, an unpaid session or another currency does not unlock the upload page", still.status === "checkout" && (await events(A.id, "video_amount_mismatch")) === 3);
  const a = await sendEvent("checkout.session.completed", videoSession(v));
  const b = await sendEvent("checkout.session.completed", videoSession(v));
  v = await video(A.id);
  check("V5", "Exact $29 payment unlocks; a replayed webhook is harmless", a === 200 && b === 200 && v.status === "paid" && (await events(A.id, "video_paid")) === 1);
  const mail = outbox().filter((m) => /Add your photos for Biscuit/.test(m.subject));
  check("V6", "Buyer gets the upload-link email once", mail.length === 1 && mail[0].text.includes(`/video/${v.token}`));
  const again = await post(`/api/song/${A.token}/video/checkout`);
  check("V7", "A second checkout for the same song goes to the existing video page", again.data?.url?.endsWith(`/video/${v.token}`));
}
{
  const bad = await upload(v.token, Buffer.from("not an image at all"));
  const small = await upload(v.token, await jpeg(600, 500, 2));
  const big = await upload(v.token, randomBytes(4_200_000));
  check("V8", "Uploads over the limits are refused with a clear message", bad.status === 400 && small.status === 400 && /too small/i.test(small.data?.error) && big.status === 413, `${bad.status}/${small.status}/${big.status}`);
  let last;
  for (let i = 0; i < 9; i++) last = await upload(v.token, await jpeg(1600, 1200, i + 3));
  const del = await api(`/api/video/${v.token}/photos/${last.data.photos[8].id}`, { method: "DELETE" });
  const thumb = await fetch(`${BASE}/api/video/${v.token}/photos/${last.data.photos[0].id}`);
  check("V9", "Photos upload, show as previews, and can be removed", last.status === 200 && del.data?.photos?.length === 8 && thumb.status === 200 && thumb.headers.get("content-type") === "image/jpeg");
  const exif = await sharp(readFileSync(`.data/blob/${(await video(A.id)).photos[0].path}`)).metadata();
  check("V10", "Stored photos carry no EXIF/GPS metadata", !exif.exif);
}
{
  const no = await post(`/api/video/${v.token}/analyze`, { adOptIn: false });
  const yes = await post(`/api/video/${v.token}/analyze`, { rightsOk: true, adOptIn: true });
  v = await video(A.id);
  check("V11", "Photo check needs the rights box; then shows a storyboard", no.status === 400 && yes.data?.status === "storyboard" && v.ad_optin === true && v.rights_ok_at);
  check("V12", "Storyboard warns about a low-quality photo", yes.data.photos.some((p) => p.warn));
}
{
  const order = v.analysis.order;
  const tooFew = await post(`/api/video/${v.token}/approve`, { order: order.slice(0, 5), take: 0, captions: true });
  const foreign = await post(`/api/video/${v.token}/approve`, { order: [...order.slice(0, 7), "deadbeef0000"], take: 0, captions: true });
  const [x, y] = await Promise.all([
    post(`/api/video/${v.token}/approve`, { order: [...order].reverse(), take: 0, captions: false }),
    post(`/api/video/${v.token}/approve`, { order, take: 0, captions: true }),
  ]);
  check("V13", "Approve refuses too few or foreign photos", tooFew.status === 400 && foreign.status === 400);
  let d;
  for (let i = 0; i < 40 && d?.status !== "delivered"; i++) {
    await sleep(500);
    d = (await api(`/api/video/${v.token}/status`)).data;
  }
  v = await video(A.id);
  check("V14", "Double-click approve starts exactly one render, and it delivers", x.status === 200 && y.status === 200 && d?.status === "delivered" && v.render_attempts === 1 && (await events(A.id, "video_render_started")) === 1);
  check("V15", "The video uses the chosen take and storyboard", v.storyboard.take === 0 && v.storyboard.order.length === 8);
  const ready = outbox().filter((m) => /Your video for Biscuit is ready/.test(m.subject));
  check("V16", "Ready email sent once", ready.length === 1);
  const full = await fetch(`${BASE}/api/video/${v.token}/file/9x16`);
  const part = await fetch(`${BASE}/api/video/${v.token}/file/16x9`, { headers: { Range: "bytes=0-99" } });
  const dl = await fetch(`${BASE}/api/video/${v.token}/file/9x16?download=1`);
  check("V17", "Video streams, supports byte ranges (Safari), and downloads", full.status === 200 && full.headers.get("content-type") === "video/mp4" && part.status === 206 && (await part.arrayBuffer()).byteLength === 100 && /attachment/.test(dl.headers.get("content-disposition") || ""));
  const song = await api(`/api/song/${A.token}/status`);
  check("V18", "Song page links to the finished video", song.data?.video?.status === "delivered" && song.data.video.url.endsWith(`/video/${v.token}`));
  const o = (await sql`SELECT expires_at FROM orders WHERE id = ${A.id}`)[0];
  check("V19", "Song and video stay up at least 30 days after the video", o.expires_at.getTime() > Date.now() + 29 * 86400_000);
}
{
  const gt = tok();
  await sql`UPDATE orders SET gift_token = ${gt}, gift_take = 0 WHERE id = ${A.id}`;
  const page = await (await fetch(`${BASE}/gift/${gt}`)).text();
  const gv = await fetch(`${BASE}/api/gift/${gt}/video`, { headers: { Range: "bytes=0-9" } });
  const guess = await fetch(`${BASE}/api/gift/${tok()}/video`);
  check("V20", "Gift page offers the video; wrong gift links get nothing", page.includes(`/api/gift/${gt}/video`) && gv.status === 206 && guess.status === 404);
}
{
  const no = await fetch(`${BASE}/api/admin/videos`);
  const yes = await (await fetch(`${BASE}/api/admin/videos`, { headers: ADMIN })).text();
  const log = await (await fetch(`${BASE}/api/admin/orders`, { headers: ADMIN })).text();
  check("V21", "Admin video list is password protected; the order log shows video sales", no.status === 401 && yes.includes("Biscuit") && log.includes("photo videos") && log.includes("delivered"));
}
{
  await sendEvent("charge.refunded", { id: "ch_video", object: "charge", refunded: true, payment_intent: v.stripe_payment_intent });
  const r = await video(A.id);
  const file = await fetch(`${BASE}/api/video/${v.token}/file/9x16`);
  const songOk = (await sql`SELECT status FROM orders WHERE id = ${A.id}`)[0].status;
  check("V22", "Refunding the video stops it and leaves the song alone", r.status === "refunded" && file.status === 404 && songOk === "delivered");
}

// ---------- Held photo ----------
const B = await deliveredOrder("Flagtest");
{
  await post(`/api/song/${B.token}/video/checkout`);
  let vb = await video(B.id);
  // Paid with a 100%-off promotion code: Stripe sends no_payment_required, $0 and no PaymentIntent.
  await sendEvent("checkout.session.completed", videoSession(vb, { payment_status: "no_payment_required", amount_total: 0, total_details: { amount_discount: 2900 }, payment_intent: null }));
  vb = await video(B.id);
  check("V30", "A 100%-off promotion code unlocks the upload page", vb.status === "paid" && vb.amount_cents === 0);
  for (let i = 0; i < 8; i++) await upload(vb.token, await jpeg(1400, 1400, i + 20));
  const r = await post(`/api/video/${vb.token}/analyze`, { rightsOk: true, adOptIn: false });
  vb = await video(B.id);
  const alert = outbox().some((m) => /Video held: a photo was flagged/.test(m.subject));
  const flaggedThumb = await fetch(`${BASE}/api/video/${vb.token}/photos/${vb.photos[0].id}`);
  const approve = await post(`/api/video/${vb.token}/approve`, { order: vb.photos.map((p) => p.id), take: 0, captions: true });
  check("V23", "A flagged photo holds the video and alerts Keith; nothing renders", r.data?.status === "review" && vb.status === "held" && alert && approve.status === 400 && vb.render_attempts === 0, `${r.status} ${r.data?.status} ${vb.status} ${alert} ${approve.data?.status}`);
  check("V24", "The buyer can't see a flagged photo", flaggedThumb.status === 404);
  const rel = await fetch(`${BASE}/api/admin/videos`, { method: "POST", headers: { ...ADMIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${vb.id}&action=release`, redirect: "manual" });
  vb = await video(B.id);
  check("V25", "Keith can release a false alarm to the storyboard", rel.status === 303 && vb.status === "storyboard");
}

// ---------- Failed render retries once ----------
const C = await deliveredOrder("Rendertest");
{
  await post(`/api/song/${C.token}/video/checkout`);
  let vc = await video(C.id);
  await sendEvent("checkout.session.completed", videoSession(vc, { amount_total: 1900, total_details: { amount_discount: 1000 } }));
  vc = await video(C.id);
  check("V31", "A $10-off promotion code unlocks the upload page and records $19", vc.status === "paid" && vc.amount_cents === 1900);
  for (let i = 0; i < 8; i++) await upload(vc.token, await jpeg(1200, 1600, i + 40));
  const an = await post(`/api/video/${vc.token}/analyze`, { rightsOk: true, adOptIn: false });
  await post(`/api/video/${vc.token}/approve`, { order: an.data.order, take: 0, captions: true });
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    vc = await video(C.id);
    if (vc.status === "delivered") break;
  }
  const alert = outbox().some((m) => /Video render failed, retrying once/.test(m.subject));
  check("V26", "A failed render alerts Keith and retries once by itself", vc.status === "delivered" && vc.render_attempts === 2 && alert);

  // Keith re-renders a delivered video (after a render fix). The buyer is not emailed again.
  const readyBefore = outbox().filter((m) => /Your video for Rendertest is ready/.test(m.subject)).length;
  const rr = await fetch(`${BASE}/api/admin/videos`, { method: "POST", headers: { ...ADMIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${vc.id}&action=rerender`, redirect: "manual" });
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    vc = await video(C.id);
    if (vc.status === "delivered" && vc.render_attempts === 3) break;
  }
  const readyAfter = outbox().filter((m) => /Your video for Rendertest is ready/.test(m.subject)).length;
  check("V32", "Keith can re-render a delivered video; the buyer isn't emailed twice", rr.status === 303 && vc.status === "delivered" && vc.render_attempts === 3 && readyBefore === 1 && readyAfter === 1, `${rr.status} ${vc.status} ${vc.render_attempts} ${readyBefore} ${readyAfter}`);
}

// ---------- Cleanup deletes photos and video with the song ----------
{
  await sql`UPDATE orders SET expires_at = now() - interval '1 minute' WHERE id = ${C.id}`;
  const vc = await video(C.id);
  const cron = await fetch(`${BASE}/api/cron/cleanup`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const after = await video(C.id);
  const gone = !existsSync(`.data/blob/${vc.photos[0].path}`) && !existsSync(`.data/blob/${vc.outputs["9x16"].path}`);
  const page = await api(`/api/video/${vc.token}/status`);
  check("V27", "Photos and video are deleted with the song", cron.ok && after.files_deleted_at && gone && page.data?.status === "expired");
}
{
  await sql`UPDATE videos SET status = 'rendering', rendering_since = now() - interval '40 minutes' WHERE order_id = ${B.id}`;
  await fetch(`${BASE}/api/cron/cleanup`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const vb = await video(B.id);
  check("V28", "A render that died is marked failed and Keith is alerted", vb.status === "failed" && outbox().some((m) => /stuck while rendering/.test(m.subject)));
}
{
  const r = await fetch(`${BASE}/api/internal/video-run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ videoId: v.id }) });
  check("V29", "The internal render trigger needs the cron secret", r.status === 401);
}

await sql.end();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} video checks passed`);
process.exit(failed.length ? 1 : 0);
