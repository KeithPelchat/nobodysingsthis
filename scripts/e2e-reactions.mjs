// End-to-end test of reactions and reviews (PR C), against a running server in MOCK_EXTERNAL=1 mode
// with REACTIONS=1. Uses the local upload path (no Blob) and mock codes (no Stripe).
// Usage: BASE=http://localhost:3000 DATABASE_URL=... STRIPE_WEBHOOK_SECRET=... CRON_SECRET=... ADMIN_PASSWORD=... node scripts/e2e-reactions.mjs
// With OFF=1 (server started WITHOUT REACTIONS=1) it only checks that everything stays hidden.
import Stripe from "stripe";
import postgres from "postgres";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

const BASE = process.env.BASE || "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const stripe = new Stripe("sk_test_dummy");
const WH = process.env.STRIPE_WEBHOOK_SECRET;
const AUTH = { authorization: "Basic " + Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString("base64") };

const results = [];
function check(ac, name, ok, detail = "") {
  results.push({ ac, name, ok: Boolean(ok) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${ac}  ${name}${detail ? `  (${detail})` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tok = () => randomBytes(32).toString("base64url");
let ipN = 50;
async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { "Content-Type": "application/json", "x-forwarded-for": opts.ip || `10.9.0.${ipN++ % 250}`, ...(opts.headers || {}) },
    body: opts.body && typeof opts.body !== "string" && !(opts.body instanceof Uint8Array) ? JSON.stringify(opts.body) : opts.body,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}
const outbox = () =>
  existsSync(".data/outbox.jsonl") ? readFileSync(".data/outbox.jsonl", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const events = async (id, type) => (await sql`SELECT count(*)::int AS n FROM order_events WHERE order_id = ${id} AND type = ${type}`)[0].n;
const rows = async (orderId) => sql`SELECT * FROM testimonials WHERE order_id = ${orderId} ORDER BY created_at`;

/** A delivered song order, made directly in the database (with a gift link). */
async function deliveredOrder(name) {
  const id = (await sql`SELECT gen_random_uuid() AS id`)[0].id;
  mkdirSync(`.data/songs/${id}`, { recursive: true });
  writeFileSync(`.data/songs/${id}/take.mp3`, Buffer.alloc(2000, 1));
  const lyrics = { title: `${name}'s Song`, verse1: ["a"], preChorus: ["b"], chorus: ["c"], verse2: ["d"], outro: ["e"] };
  const takes = [{ round: 1, index: 0, blobPath: `songs/${id}/take.mp3`, durationMs: 140000, createdAt: new Date().toISOString() }];
  const token = tok();
  const giftToken = tok();
  await sql`
    INSERT INTO orders (id, token, status, recipient_name, relationship, occasion, tone, style, voice, buyer_email,
      lyrics, takes, paid_at, delivered_at, expires_at, generations_used, amount_cents, gift_token, gift_from)
    VALUES (${id}, ${token}, 'delivered', ${name}, 'my dad', 'Birthday', 'Playful', 'country', 'male', 'buyer@example.test',
      ${sql.json(lyrics)}, ${sql.json(takes)}, now(), now(), now() + interval '30 days', 1, 2900, ${giftToken}, 'Keith')`;
  return { id, token, giftToken };
}

/** A test video made with ffmpeg: colour bars plus a tone, with a fake GPS location tag. */
function makeVideo(file, seconds, { mov = false } = {}) {
  const args = [
    "-hide_banner", "-y",
    "-f", "lavfi", "-i", `testsrc=size=640x360:rate=30:duration=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`,
    "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest",
    "-metadata", "location=+40.7128-074.0060/",
    "-metadata", "com.apple.quicktime.location.ISO6709=+40.7128-074.0060/",
    "-metadata", "title=secret title",
    ...(mov ? ["-movflags", "use_metadata_tags"] : []),
    file,
  ];
  const r = spawnSync(ffmpegPath, args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr.slice(-800));
  return readFileSync(file);
}
const probe = (file) => spawnSync(ffmpegPath, ["-hide_banner", "-i", file], { encoding: "utf8" }).stderr;

const boxes = { rightsOk: true, peopleOk: true, siteOk: true, adsOk: false };
/** Start, upload (local path) and finish one reaction video. Returns the finish response. */
async function shareVideo(via, token, buf, ext, over = {}, ip) {
  const start = await api(`/api/share/${via}/${token}/video`, { method: "POST", body: { displayName: "Sarah K.", ...boxes, ...over }, ip });
  if (start.status !== 200) return { start, finish: null };
  const pathname = `${start.data.prefix}${randomBytes(8).toString("hex")}.${ext}`;
  const put = await fetch(`${BASE}/api/share/${via}/${token}/video/local?id=${start.data.id}&pathname=${encodeURIComponent(pathname)}`, { method: "PUT", body: buf });
  if (!put.ok) return { start, finish: { status: put.status, data: await put.json().catch(() => null) } };
  const finish = await api(`/api/share/${via}/${token}/video/finish`, { method: "POST", body: { id: start.data.id, pathname }, ip });
  return { start, finish, pathname };
}

mkdirSync(".data/tmp", { recursive: true });
const mp4_12 = makeVideo(".data/tmp/r12.mp4", 12);
const mov_12 = makeVideo(".data/tmp/r12.mov", 12, { mov: true });
const mp4_5 = makeVideo(".data/tmp/r5.mp4", 5);

if (process.env.OFF === "1") {
  // ---------- C16: with REACTIONS off nothing shows ----------
  const A = await deliveredOrder("Offtest");
  // Pages stream, so "not found" arrives with a 200 status: check that no form is shown.
  const page = await (await fetch(`${BASE}/song/${A.token}/share`)).text();
  const gpage = await (await fetch(`${BASE}/gift/${A.giftToken}/share`)).text();
  const s = await api(`/api/song/${A.token}/status`);
  const songHtml = await (await fetch(`${BASE}/song/${A.token}`)).text();
  const giftHtml = await (await fetch(`${BASE}/gift/${A.giftToken}`)).text();
  const text = await api(`/api/share/song/${A.token}/text`, { method: "POST", body: { kind: "review", rating: 5, body: "Great", displayName: "A", siteOk: true } });
  check("C16", "With REACTIONS off: share pages show nothing, share API 404, no ask on song or gift page",
    !page.includes("Share my video") && !gpage.includes("Are you 18 or older?") && text.status === 404 && s.data?.share === null && !songHtml.includes("Hit record") && !giftHtml.includes("Have someone film you"));
} else {
  // ---------- C1: song-ready email (through the real order flow) ----------
  {
    const draft = (await api("/api/lyrics", { method: "POST", body: { recipientName: "Emailtest", relationship: "my dad", occasion: "Birthday", tone: "Playful", style: "power_ballad", voice: "male", details: ["Snores like a chainsaw"], buyerEmail: "buyer@example.test" } })).data.token;
    await api("/api/checkout", { method: "POST", body: { token: draft } });
    const o = (await sql`SELECT * FROM orders WHERE token = ${draft}`)[0];
    const payload = JSON.stringify({ id: `evt_${randomBytes(6).toString("hex")}`, object: "event", type: "checkout.session.completed", data: { object: { id: o.stripe_session_id, object: "checkout.session", payment_status: "paid", amount_total: 2900, amount_subtotal: 2900, currency: "usd", metadata: { order_id: o.id }, client_reference_id: o.id, payment_intent: `pi_r_${o.id.slice(0, 8)}` } } });
    await fetch(`${BASE}/api/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: WH }) }, body: payload });
    let mail;
    for (let i = 0; i < 60 && !mail; i++) {
      await sleep(500);
      mail = outbox().find((m) => m.subject === "Your song for Emailtest is ready 🎵");
    }
    const t = mail?.text ?? "";
    const iDelivery = t.indexOf(`/song/${draft}\n`);
    const iAsk = t.indexOf("Giving it in person? Hit record before you press play.");
    check("C1", "Song-ready email: subject unchanged, film-it ask comes after the delivery link, with tips and the share link",
      Boolean(mail) && iDelivery > 0 && iAsk > iDelivery && t.includes(`/song/${draft}/share`) && t.includes("whatever their reaction") && t.includes("Hold the phone tall."));
    check("C1", "The ask is logged once as shown", (await events(o.id, "share_ask_shown")) >= 1 && Boolean((await sql`SELECT share_prompted_at FROM orders WHERE id = ${o.id}`)[0].share_prompted_at));
  }

  // ---------- C2: song page and gift page ----------
  const A = await deliveredOrder("Biscuit");
  {
    const s = await api(`/api/song/${A.token}/status`);
    const songHtml = await (await fetch(`${BASE}/song/${A.token}`)).text();
    const giftHtml = await (await fetch(`${BASE}/gift/${A.giftToken}`)).text();
    check("C2", "Song page shows the ask and a share button", s.data?.share?.url === `/song/${A.token}/share` && songHtml.includes("Hit record before you press play") && songHtml.includes("Share a reaction or review"));
    check("C2", "Gift page before unwrap shows one film line, and no camera prompt", giftHtml.includes("Have someone film you before you tap.") && !/getUserMedia|capture=/.test(giftHtml));
    const sp = await fetch(`${BASE}/song/${A.token}/share`);
    const gp = await fetch(`${BASE}/gift/${A.giftToken}/share`);
    check("C2", "Share pages open for the buyer and the recipient", sp.status === 200 && gp.status === 200 && (await events(A.id, "share_page_opened")) >= 2);
    const guess = await fetch(`${BASE}/song/${tok()}/share`);
    check("C2", "A guessed share link shows nothing", (await guess.text()).includes("isn") || guess.status === 404);
  }

  // ---------- C4, C6: a passing upload (MOV with sound and a location tag) ----------
  let first;
  {
    const r = await shareVideo("song", A.token, mov_12, "mov", { rating: 5, body: "He cried laughing", signName: "Sarah Keller" });
    first = (await rows(A.id))[0];
    check("C6", "A passing upload shows a free-song code at once", r.finish?.status === 200 && /^MOCK|^NST-/.test(r.finish.data?.code ?? "") && first?.reward_code === r.finish.data.code, r.finish?.data?.note ?? "");
    const stored = `.data/blob/${first.original_path}`;
    const info = probe(stored);
    check("C4", "Stored copy keeps its sound and has no location or other tags", /Audio: aac/.test(info) && /Video: h264/.test(info) && !/location|ISO6709|secret title/i.test(info));
    check("C4", "Original upload is deleted", !existsSync(`.data/blob/${r.pathname}`));
    check("C6", "Consent link is returned, reward logged once", r.finish.data?.consentUrl?.includes("/consent/") && (await events(A.id, "reward_issued")) === 1);
    check("C6", "Code is saved with its Stripe id; poster and frame sheet made", Boolean(first.reward_stripe_id) && existsSync(`.data/blob/${first.poster_path}`) && existsSync(`.data/blob/${first.sheet_path}`));
    check("C10", "The uploader's own signature is recorded with name, time and scope", first.subject_consents.length === 1 && first.subject_consents[0].name === "Sarah Keller" && first.subject_consents[0].signed_at && first.subject_consents[0].scope === "site_social");
    const view = await (await fetch(`${BASE}/song/${A.token}/share`)).text();
    check("C6", "Coming back to the share page shows the same code", view.includes(first.reward_code));
  }

  // ---------- C7: a second upload on the same order ----------
  {
    const r = await shareVideo("gift", A.giftToken, mp4_12, "mp4", { adult: true });
    check("C7", "A second upload on the same order (even from the recipient) gets no second code", r.finish?.status === 200 && !r.finish.data.code && /already got/.test(r.finish.data.note) && (await sql`SELECT count(*)::int AS n FROM testimonials WHERE order_id = ${A.id} AND reward_code IS NOT NULL`)[0].n === 1);
  }

  // ---------- C8: no person, missing box, too short ----------
  {
    const N = await deliveredOrder("Noperson");
    const r = await shareVideo("song", N.token, mp4_12, "mp4");
    check("C8", "No person visible: no code, and it says why", r.finish?.status === 200 && !r.finish.data.code && /couldn't see a person/.test(r.finish.data.note));
    const M = await deliveredOrder("Nobox");
    const r2 = await shareVideo("song", M.token, mp4_12, "mp4", { siteOk: false });
    check("C8", "Missing the box needed for the code: no code, and it says why", r2.finish?.status === 200 && !r2.finish.data.code && /required box/.test(r2.finish.data.note));
    const r3 = await api(`/api/share/song/${M.token}/video`, { method: "POST", body: { displayName: "X", rightsOk: false, peopleOk: true, siteOk: true, adsOk: false } });
    check("C8", "A required box unticked: the upload can't start", r3.status === 400);
    const S = await deliveredOrder("Shorttest");
    const r4 = await shareVideo("song", S.token, mp4_5, "mp4");
    check("C8", "Under 10 seconds: no code, and it says why", r4.finish?.status === 200 && !r4.finish.data.code && /under 10 seconds/.test(r4.finish.data.note));
    const B = await deliveredOrder("Badfile");
    const r5 = await shareVideo("song", B.token, Buffer.from("this is not a video"), "mp4");
    check("C8", "A file that isn't a video is refused and its row removed", r5.finish?.status === 400 && (await rows(B.id)).length === 0);
  }

  // ---------- C9: recipients under 18 ----------
  {
    const T = await deliveredOrder("Teentest");
    const a = await api(`/api/share/gift/${T.giftToken}/text`, { method: "POST", body: { kind: "thank_you", body: "Thanks!", adult: false } });
    const b = await api(`/api/share/gift/${T.giftToken}/video`, { method: "POST", body: { displayName: "T", ...boxes } });
    check("C9", "A recipient who isn't 18+ can't send anything", a.status === 403 && b.status === 403 && (await rows(T.id)).length === 0);
    const html = await (await fetch(`${BASE}/gift/${T.giftToken}/share`)).text();
    check("C9", "The recipient share page asks 'Are you 18 or older?' first", html.includes("Are you 18 or older?") && !html.includes("Share my video"));
    const ty = await api(`/api/share/gift/${T.giftToken}/text`, { method: "POST", body: { kind: "thank_you", body: "Thanks Keith! Best gift ever.", displayName: "Teen's mom", adult: true } });
    const row = (await rows(T.id))[0];
    check("C9", "An adult recipient can send a thank-you note (no code for it)", ty.status === 200 && row?.kind === "thank_you" && row.source === "recipient" && !row.reward_code);
  }

  // ---------- C5, C13: written reviews ----------
  {
    const R = await deliveredOrder("Reviewtest");
    const ok = await api(`/api/share/song/${R.token}/text`, { method: "POST", body: { kind: "review", rating: 5, body: "Dad played it six times.", displayName: "Mike R.", context: "for my dad's 60th", siteOk: true } });
    const r0 = (await rows(R.id))[0];
    check("C5", "A review with stars and text saves (no code)", ok.status === 200 && r0?.status === "pending" && r0.rating === 5 && r0.context_line === "for my dad's 60th" && !r0.reward_code);
    const slur = readFileSync("src/lib/blocklists.ts", "utf8").match(/SLURS[^[]*\[\s*"([^"]+)"/)?.[1];
    const held = await api(`/api/share/song/${R.token}/text`, { method: "POST", body: { kind: "review", rating: 4, body: `funny but my uncle is a ${slur}`, displayName: "Z", siteOk: true } });
    const r1 = (await rows(R.id))[1];
    check("C5", "A slur in a review holds it for review", held.status === 200 && r1?.status === "held" && /slur/.test(r1.held_reason ?? ""));
    const noBox = await api(`/api/share/song/${R.token}/text`, { method: "POST", body: { kind: "review", rating: 5, body: "Great", displayName: "Q", siteOk: false } });
    check("C5", "A review without the show-it box is refused", noBox.status === 400);
    const before = outbox().length;
    await api(`/api/share/song/${R.token}/text`, { method: "POST", body: { kind: "review", rating: 1, body: "The name was wrong.", displayName: "Unhappy", siteOk: true } });
    const alert = outbox().slice(before).find((m) => /1-star review/.test(m.subject));
    check("C13", "A 1-star review emails Keith", Boolean(alert) && alert.text.includes("The name was wrong."));
  }

  // ---------- C10: consent link ----------
  {
    const consentToken = first.consent_token;
    const page = await (await fetch(`${BASE}/consent/${consentToken}`)).text();
    const vid = await fetch(`${BASE}/api/consent/${consentToken}/video`);
    check("C10", "Consent page shows the clip to the people in it", page.includes("re in a reaction") && page.includes("Your full name") && vid.status === 200 && (await vid.arrayBuffer()).byteLength > 1000);
    const bad = await api(`/api/consent/${consentToken}`, { method: "POST", body: { action: "sign", name: "Bob", adult: false, siteOk: true, adsOk: false } });
    const s1 = await api(`/api/consent/${consentToken}`, { method: "POST", body: { action: "sign", name: "Bob Keller", adult: true, siteOk: true, adsOk: true } });
    const s2 = await api(`/api/consent/${consentToken}`, { method: "POST", body: { action: "sign", name: "Ann Keller", adult: true, siteOk: true, adsOk: false } });
    const t = (await sql`SELECT * FROM testimonials WHERE id = ${first.id}`)[0];
    check("C10", "Each signer's name, time and scope are recorded (not 18+: refused)", bad.status === 400 && s1.status === 200 && s2.status === 200 && t.subject_consents.length === 3 && t.subject_consents[1].name === "Bob Keller" && t.subject_consents[1].scope === "site_social_ads" && t.subject_consents[2].scope === "site_social");
    const admin = await (await fetch(`${BASE}/api/admin/reactions`, { headers: AUTH })).text();
    check("C10", "Admin shows the signer count and names", admin.includes("signed: 3 (Sarah Keller, Bob Keller +ads, Ann Keller)"));
    // The page streams, so a missing link shows the not-found page (with a 200 status) and no form.
    const guessed = await (await fetch(`${BASE}/consent/${tok()}`)).text();
    const guessedVideo = await fetch(`${BASE}/api/consent/${tok()}/video`);
    check("C10", "A guessed consent link finds nothing", !guessed.includes("Your full name") && guessedVideo.status === 404);
  }

  // ---------- C11, C12: admin ----------
  {
    const post = (id, action, extra = {}) =>
      fetch(`${BASE}/api/admin/reactions`, { method: "POST", headers: { ...AUTH, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ id, action, ...extra }), redirect: "manual" });
    const noAuth = await fetch(`${BASE}/api/admin/reactions`);
    check("C12", "Admin needs the password", noAuth.status === 401);
    // Ann allowed site + social only, so ads is refused even though Bob and the uploader allowed more... the uploader didn't tick ads.
    const ads = await post(first.id, "approve", { scope: "site_social_ads" });
    const ok = await post(first.id, "approve", { scope: "site_social" });
    let t = (await sql`SELECT * FROM testimonials WHERE id = ${first.id}`)[0];
    check("C12", "Approve is capped by what was agreed (ads refused, site + social OK)", ads.status === 403 && ok.status === 303 && t.status === "approved" && t.approved_scope === "site_social");
    await post(first.id, "feature");
    const useAd = await post(first.id, "use", { where: "ad", url: "" });
    const useIg = await post(first.id, "use", { where: "instagram", url: "https://instagram.com/p/x" });
    t = (await sql`SELECT * FROM testimonials WHERE id = ${first.id}`)[0];
    check("C12", "Feature works; a use is recorded, but not in an ad it wasn't approved for", t.featured && useAd.status === 403 && useIg.status === 303 && (await sql`SELECT count(*)::int AS n FROM testimonial_uses WHERE testimonial_id = ${first.id}`)[0].n === 1);

    const K = await deliveredOrder("Kidtest");
    await shareVideo("song", K.token, mp4_12, "mp4", { signName: "Parent Name", adsOk: true });
    const kid = (await rows(K.id))[0];
    const kidSocial = await post(kid.id, "approve", { scope: "site_social" });
    const kidAds = await post(kid.id, "approve", { scope: "site_social_ads" });
    const kidSite = await post(kid.id, "approve", { scope: "site" });
    check("C11", "A clip flagged as showing someone under 18 can't be approved for social, ads (or the site)", kid.minors_present && kidSocial.status === 403 && kidAds.status === 403 && kidSite.status === 403);
    check("C11", "Kids on camera still get the code (they're just kept out of marketing)", Boolean(kid.reward_code));

    const review = (await sql`SELECT t.* FROM testimonials t JOIN orders o ON o.id = t.order_id WHERE o.recipient_name = 'Reviewtest' AND t.rating = 5`)[0];
    const badReason = await post(review.id, "reject", { reason: "too negative" });
    const rej = await post(review.id, "reject", { reason: "spam" });
    const rr = (await sql`SELECT * FROM testimonials WHERE id = ${review.id}`)[0];
    check("C12", "Reject needs a listed reason", badReason.status === 400 && rej.status === 303 && rr.status === "rejected" && rr.reject_reason === "spam");
    const csv = await fetch(`${BASE}/api/admin/reactions?csv=1`, { headers: AUTH });
    const csvText = await csv.text();
    check("C12", "CSV downloads with the rows", csv.headers.get("content-type")?.includes("text/csv") && csvText.split("\n").length > 5 && csvText.includes("reward_code"));
    const flagged = await deliveredOrder("Flagtest");
    const fr = await shareVideo("song", flagged.token, mp4_12, "mp4");
    const fRow = (await rows(flagged.id))[0];
    check("C12", "A video the frame check flags is held, gets no code until Keith looks", fRow.status === "held" && !fr.finish.data.code && /look/.test(fr.finish.data.note));
    const give = await post(fRow.id, "reward");
    check("C12", "Keith can give the code after looking", give.status === 303 && Boolean((await sql`SELECT reward_code FROM testimonials WHERE id = ${fRow.id}`)[0].reward_code));

    // Withdraw from the consent link: status withdrawn, Keith is emailed the uses to take down.
    const before = outbox().length;
    const w = await api(`/api/consent/${first.consent_token}`, { method: "POST", body: { action: "withdraw", name: "ann keller" } });
    t = (await sql`SELECT * FROM testimonials WHERE id = ${first.id}`)[0];
    const mail = outbox().slice(before).find((m) => /withdrawn/.test(m.subject));
    check("C10", "Withdraw works: the video is withdrawn, unfeatured, and Keith gets the list of uses", w.status === 200 && t.status === "withdrawn" && !t.featured && t.subject_consents[2].withdrawn_at && mail?.text.includes("instagram https://instagram.com/p/x"));
    const reSign = await api(`/api/consent/${first.consent_token}`, { method: "POST", body: { action: "sign", name: "Late Signer", adult: true, siteOk: true, adsOk: false } });
    const reApprove = await post(first.id, "approve", { scope: "site" });
    check("C12", "A withdrawn video can't be signed or approved again", reSign.status === 409 && reApprove.status === 403);
  }

  // ---------- C14: cleanup ----------
  {
    const U = await deliveredOrder("Cleanup");
    await shareVideo("song", U.token, mp4_12, "mp4", { siteOk: false }); // no permission to show
    const C = await deliveredOrder("Keepme");
    await shareVideo("song", C.token, mp4_12, "mp4"); // permission given
    const un = (await rows(U.id))[0];
    const ke = (await rows(C.id))[0];
    await sql`UPDATE testimonials SET created_at = now() - interval '31 days' WHERE id IN ${sql([un.id, ke.id])}`;
    const cron = await fetch(`${BASE}/api/cron/cleanup`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    const cj = await cron.json();
    const unAfter = await rows(U.id);
    const keAfter = await rows(C.id);
    check("C14", "Cleanup deletes an unconsented row and its files after 30 days, and keeps a consented one",
      cron.ok && cj.reactionsDeleted >= 1 && unAfter.length === 0 && !existsSync(`.data/blob/${un.original_path}`) && keAfter.length === 1 && existsSync(`.data/blob/${ke.original_path}`));
    const wd = (await sql`SELECT * FROM testimonials WHERE id = ${first.id}`)[0];
    check("C14", "A withdrawn video's files are deleted; its row stays as the record of uses", Boolean(wd.files_deleted_at) && !wd.original_path && !existsSync(`.data/blob/${first.original_path}`));
  }

  // ---------- Expired songs close sharing ----------
  {
    const E = await deliveredOrder("Expired");
    await sql`UPDATE orders SET expires_at = now() - interval '1 minute' WHERE id = ${E.id}`;
    const r = await api(`/api/share/song/${E.token}/text`, { method: "POST", body: { kind: "review", rating: 5, body: "Great", displayName: "A", siteOk: true } });
    check("extra", "Sharing closes when the song link expires", r.status === 404);
  }
}

await sql.end();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} reaction checks passed`);
process.exit(failed.length ? 1 : 0);
