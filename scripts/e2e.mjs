// End-to-end acceptance test against a running server in MOCK_EXTERNAL=1 mode.
// Usage: BASE=http://localhost:3000 DATABASE_URL=... STRIPE_WEBHOOK_SECRET=... node scripts/e2e.mjs
import Stripe from "stripe";
import postgres from "postgres";
import { readFileSync, existsSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const stripe = new Stripe("sk_test_dummy");
const WH = process.env.STRIPE_WEBHOOK_SECRET;

const results = [];
function check(ac, name, ok, detail = "") {
  results.push({ ac, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  AC${ac}  ${name}${detail ? `  (${detail})` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { "Content-Type": "application/json", "x-forwarded-for": opts.ip || "10.0.0.1", ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}
const form = (over = {}) => ({
  recipientName: "Biscuit",
  relationship: "our dog",
  occasion: "Christmas",
  tone: "Playful",
  style: "power_ballad",
  voice: "male",
  details: ["Jumped on the counter and ate the whole Christmas ham"],
  buyerEmail: "buyer@example.test",
  ...over,
});
async function sendWebhook(order, overrides = {}) {
  const event = {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: order.stripe_session_id || `cs_test_${order.id}`,
        object: "checkout.session",
        payment_status: "paid",
        amount_total: 2900,
        currency: "usd",
        metadata: { order_id: order.id },
        client_reference_id: order.id,
        payment_intent: `pi_test_${order.id.slice(0, 8)}`,
        // A real session always has a subtotal; without a discount it equals the total.
        amount_subtotal: overrides.amount_subtotal ?? overrides.amount_total ?? 2900,
        ...overrides,
      },
    },
  };
  const payload = JSON.stringify(event);
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: WH });
  const res = await fetch(`${BASE}/api/stripe/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "stripe-signature": header },
    body: payload,
  });
  return res.status;
}
async function waitFor(token, pred, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const { data } = await api(`/api/song/${token}/status`);
    if (data && pred(data)) return data;
    await sleep(500);
  }
  return null;
}
const order = async (token) => (await sql`SELECT * FROM orders WHERE token = ${token}`)[0];
const events = async (id, type) => (await sql`SELECT * FROM order_events WHERE order_id = ${id} AND type = ${type}`).length;
const outbox = () =>
  existsSync(".data/outbox.jsonl")
    ? readFileSync(".data/outbox.jsonl", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];

// ---------- AC1 / AC2: landing page ----------
{
  const html = await (await fetch(BASE + "/")).text();
  check(1, "Landing has headline, demo player and Make my song", /funny custom song/i.test(html) && html.includes("power-ballad.mp3") && html.includes("Make my song"));
  const demo = await fetch(BASE + "/demos/power-ballad.mp3");
  check(1, "Demo audio is served", demo.ok && demo.headers.get("content-type")?.includes("audio"), demo.headers.get("content-type"));
  check(2, "States songs are made by AI", html.includes("Songs are written and sung by AI."));
  check(2, "No countdown timer or reviews section", !/countdown|testimonial|reviews|★★★★★/i.test(html));
}

// ---------- AC4: required fields ----------
{
  const r = await api("/api/lyrics", { method: "POST", body: { details: [] } });
  const f = r.data?.fields || {};
  const need = ["recipientName", "relationship", "occasion", "tone", "style", "voice", "buyerEmail"];
  check(4, "Missing fields each get a message", r.status === 400 && need.every((k) => f[k]), Object.keys(f).join(","));
  const bad = await api("/api/lyrics", { method: "POST", body: form({ buyerEmail: "not-an-email" }) });
  check(4, "Invalid email is rejected", bad.status === 400 && bad.data?.fields?.buyerEmail);
  const long = await api("/api/lyrics", { method: "POST", body: form({ details: ["x".repeat(151)] }) });
  check(4, "Detail over 150 chars is rejected", long.status === 400 && long.data?.fields?.detail0);
}

// ---------- AC7: content filter on the form ----------
{
  const cases = [
    ["slur", "He is such a faggot about Christmas"],
    ["threat", "I will hurt you if you eat the ham again"],
    ["sexual", "She is so sexy in her ugly sweater"],
    ["crime claim", "Uncle Dave got arrested for DUI last year"],
    ["real artist", "Make it sound like Celine Dion"],
    ["real artist 2", "In the style of Taylor Swift please"],
    ["drugs", "He smoked weed at Thanksgiving"],
  ];
  for (const [name, detail] of cases) {
    const r = await api("/api/lyrics", { method: "POST", body: form({ details: [detail] }), ip: "10.0.0.7" });
    check(7, `Form blocks ${name}`, r.status === 422 && r.data?.fields?.detail0, r.data?.error);
  }
  const ok = await api("/api/lyrics", { method: "POST", body: form({ recipientName: "Taylor", details: ["Steals all the blankets every night"] }), ip: "10.0.0.7" });
  check(7, "Allows a recipient named Taylor and harmless 'steals'", ok.status === 200, ok.data?.error);
}

// ---------- AC3, 5, 6, 7 (edits), 9, 10, 11, 12, 14, 15 ----------
const utm = { utm_source: "instagram", utm_medium: "reel", utm_campaign: "biscuit_ham", utm_content: "reel_01" };
const t0 = Date.now();
const created = await api("/api/lyrics", { method: "POST", body: form({ utm }) });
const ms = Date.now() - t0;
const d = created.data;
check(5, "Lyrics returned in verse/pre-chorus/chorus/verse/outro shape", created.status === 200 && d?.lyrics?.verse1?.length && d.lyrics.preChorus?.length && d.lyrics.chorus?.length && d.lyrics.verse2?.length && d.lyrics.outro?.length && d.breakLabel, `${ms} ms in mock mode`);
const token = d.token;
check(15, "Token is long and random (256-bit)", /^[A-Za-z0-9_-]{43}$/.test(token));

for (let i = 1; i <= 3; i++) {
  const r = await api("/api/lyrics/regenerate", { method: "POST", body: { token } });
  check(6, `Regeneration ${i} allowed`, r.status === 200 && r.data?.regensLeft === 3 - i);
}
{
  const r = await api("/api/lyrics/regenerate", { method: "POST", body: { token } });
  check(6, "4th regeneration refused with a message", r.status === 429 && /rewrites/i.test(r.data?.error || ""), r.data?.error);
}
{
  const edited = { ...d.lyrics, title: "Biscuit, You Ham Thief", chorus: ["Biscuit! You ate the Christmas ham!", ...d.lyrics.chorus.slice(1)] };
  const r = await api("/api/lyrics", { method: "PUT", body: { token, lyrics: edited } });
  const o = await order(token);
  check(6, "Hand edits are saved", r.status === 200 && o.lyrics.title === "Biscuit, You Ham Thief" && o.lyrics_edited === true);
  const blocked = await api("/api/lyrics", { method: "PUT", body: { token, lyrics: { ...edited, verse1: ["Biscuit sounds like Mariah Carey", ...edited.verse1.slice(1)] } } });
  const blocked2 = await api("/api/lyrics", { method: "PUT", body: { token, lyrics: { ...edited, verse2: ["We all got high on cocaine", ...edited.verse2.slice(1)] } } });
  const o2 = await order(token);
  check(7, "Hand-edited lyrics with an artist or drugs are blocked", blocked.status === 422 && blocked2.status === 422 && o2.lyrics.title === "Biscuit, You Ham Thief");
}

// Lyric versions: go back to an earlier version for free, hand edits survive a switch
{
  const now = await api(`/api/lyrics?token=${token}`);
  check("versions", "All 4 lyric versions are kept (first draft + 3 rewrites)", now.data?.versions === 4 && now.data?.version === 3, `${now.data?.versions}/${now.data?.version}`);
  const back = await api("/api/lyrics/version", { method: "POST", body: { token, version: 0 } });
  check("versions", "Going back to version 1 restores the first draft without using a rewrite", back.status === 200 && back.data?.version === 0 && JSON.stringify(back.data?.lyrics) === JSON.stringify(d.lyrics) && back.data?.regensLeft === 0);
  const fwd = await api("/api/lyrics/version", { method: "POST", body: { token, version: 3 } });
  check("versions", "Hand edits are still there after switching away and back", fwd.status === 200 && fwd.data?.lyrics?.title === "Biscuit, You Ham Thief");
  const bad = await api("/api/lyrics/version", { method: "POST", body: { token, version: 9 } });
  check("versions", "A version that doesn't exist is refused", bad.status === 400);
}

// Checkout (mock) and AC9: visiting success URL without paying starts nothing
{
  const r = await api("/api/checkout", { method: "POST", body: { token } });
  check(8, "Checkout starts (mock Stripe)", r.status === 200 && r.data?.url, r.data?.url);
  const page = await fetch(`${BASE}/song/${token}?paid=1`);
  await sleep(2500);
  const o = await order(token);
  check(9, "Success URL without payment does not start a song", page.ok && o.status === "checkout" && o.generations_used === 0 && (await events(o.id, "take_ok")) === 0);
  const forged = await fetch(`${BASE}/api/stripe/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "stripe-signature": "t=1,v1=bad" },
    body: JSON.stringify({ type: "checkout.session.completed" }),
  });
  const o2 = await order(token);
  check(9, "Webhook with a bad signature is rejected", forged.status === 400 && o2.status === "checkout");
  const wrong = await sendWebhook(o2, { amount_total: 100 });
  const o3 = await order(token);
  check(8, "A paid amount other than $29 USD starts nothing", wrong === 200 && o3.status === "checkout");
}

// Pay via signed webhook
{
  const o = await order(token);
  const s = await sendWebhook(o);
  const dup = await sendWebhook(o); // Stripe retries must not double-generate
  check(9, "Signed webhook accepted (and duplicate is harmless)", s === 200 && dup === 200);
  const gen = await waitFor(token, (v) => v.status === "generating", 5000);
  check(11, "Page shows progress while generating", Boolean(gen));
  const done = await waitFor(token, (v) => v.status === "delivered" && v.takes.length > 0, 30000);
  check(11, "Status switches to delivered with a player (no reload needed)", Boolean(done));
  const o2 = await order(token);
  check(3, "UTM tags carried to the paid order", o2.utm?.utm_source === "instagram" && o2.utm?.utm_campaign === "biscuit_ham" && o2.paid_at);
  const mail = outbox().find((m) => m.to === "buyer@example.test" && m.text.includes(`/song/${token}`));
  check(10, "Buyer email with the download link", Boolean(mail) && o2.buyer_emailed_at);
  const audio = await fetch(`${BASE}/api/song/${token}/audio/0`);
  const buf = Buffer.from(await audio.arrayBuffer());
  check(10, "Song MP3 streams from the download page", audio.ok && audio.headers.get("content-type") === "audio/mpeg" && buf.length > 100000, `${buf.length} bytes`);
  const dl = await fetch(`${BASE}/api/song/${token}/audio/0?download=1`);
  check(10, "MP3 download has an attachment filename", /attachment; filename=/.test(dl.headers.get("content-disposition") || ""));
  check(10, "Planned song length is 2 to 2.5 minutes", o2.music_ms_used >= 120000 && o2.music_ms_used <= 150000, `${o2.music_ms_used} ms`);
}

// AC12 + AC14: re-roll once, then refused
{
  const r1 = await api(`/api/song/${token}/reroll`, { method: "POST" });
  const r2 = await api(`/api/song/${token}/reroll`, { method: "POST" });
  check(12, "First re-roll starts", r1.status === 202);
  check(12, "Second re-roll by direct request is refused", r2.status === 409, r2.data?.error);
  const done = await waitFor(token, (v) => v.status === "delivered" && v.takes.length === 2 && !v.rerolling, 30000);
  check(12, "Re-roll take appears and the button is gone", Boolean(done) && done.canReroll === false);
  const r3 = await api(`/api/song/${token}/reroll`, { method: "POST" });
  check(12, "Re-roll after completion is refused", r3.status === 409);
  const o = await order(token);
  await sendWebhook(o); // replayed payment webhook
  await sleep(1500);
  const o2 = await order(token);
  check(14, "Order never exceeds 2 generations", o2.generations_used === 2 && o2.takes.length === 2);
  let dbBlocked = false;
  try {
    await sql`UPDATE orders SET generations_used = 3 WHERE id = ${o2.id}`;
  } catch {
    dbBlocked = true;
  }
  check(14, "Database refuses a 3rd generation", dbBlocked);
}

// Gift link: buyer picks a take, adds From + note; recipient sees only that take
let giftToken;
{
  const g = await api(`/api/song/${token}/gift`, { method: "PUT", body: { from: "Keith", note: "Merry Christmas! Biscuit says sorry.", take: 1 } });
  giftToken = g.data?.gift?.url?.split("/gift/")[1];
  check("gift", "Gift link is created with an unguessable token", g.status === 200 && /^[A-Za-z0-9_-]{43}$/.test(giftToken || "") && giftToken !== token);
  const again = await api(`/api/song/${token}/gift`, { method: "PUT", body: { from: "Keith", note: "Updated note", take: 0 } });
  check("gift", "Changing the gift keeps the same link and switches the take", again.data?.gift?.url?.endsWith(giftToken) && again.data?.gift?.take === 0);
  await api(`/api/song/${token}/gift`, { method: "PUT", body: { from: "Keith", note: "Merry Christmas! Biscuit says sorry.", take: 1 } });
  const bad = await api(`/api/song/${token}/gift`, { method: "PUT", body: { from: "Keith", note: "I will hurt you if you eat the ham again", take: 1 } });
  check("gift", "A violent gift note is blocked", bad.status === 422 && bad.data?.fields?.giftNote);
  const badTake = await api(`/api/song/${token}/gift`, { method: "PUT", body: { from: "Keith", note: "", take: 5 } });
  check("gift", "A take that doesn't exist is refused", badTake.status === 400);

  const page = await fetch(`${BASE}/gift/${giftToken}`);
  const html = await page.text();
  const o = await order(token);
  check("gift", "Gift page has a personal link preview", page.ok && html.includes("A song for Biscuit") && html.includes("From Keith. Tap to unwrap."));
  check("gift", "Gift page never shows the buyer's link or email", !html.includes(token) && !html.includes(o.buyer_email));
  const audio = await fetch(`${BASE}/api/gift/${giftToken}/audio?download=1`);
  const bytes = (await audio.arrayBuffer()).byteLength;
  check("gift", "Gift audio streams the chosen take as a download", audio.ok && bytes > 10000 && /attachment/.test(audio.headers.get("content-disposition") || ""));
  const opened = await fetch(`${BASE}/api/gift/${giftToken}/opened`, { method: "POST" });
  const s2 = await api(`/api/song/${token}/status`);
  check("gift", "Buyer sees the gift was opened", opened.ok && Boolean(s2.data?.gift?.openedAt));
  const guess = await fetch(`${BASE}/api/gift/${"B".repeat(43)}/audio`);
  check("gift", "A guessed gift token finds nothing", guess.status === 404);
  const mail = outbox().find((m) => m.to === o.buyer_email && /ready/.test(m.subject));
  check("gift", "Song-ready email links to the gift box", Boolean(mail) && mail.text.includes(`/song/${token}#gift`));
}

// AC15: expiry
{
  await sql`UPDATE orders SET expires_at = now() - interval '1 minute' WHERE token = ${token}`;
  const a = await fetch(`${BASE}/api/song/${token}/audio/0`);
  const s = await api(`/api/song/${token}/status`);
  check(15, "Link stops working after expiry", a.status === 410 && s.data?.status === "expired" && s.data?.takes.length === 0);
  const ga = await fetch(`${BASE}/api/gift/${giftToken}/audio`);
  check(15, "Gift link stops working after expiry too", ga.status === 410 && s.data?.gift === null);
  const guess = await fetch(`${BASE}/api/song/${"A".repeat(43)}/audio/0`);
  check(15, "A guessed token finds nothing", guess.status === 404);
  const cron = await fetch(`${BASE}/api/cron/cleanup`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const cj = await cron.json();
  const o = await order(token);
  check(15, "Daily cleanup deletes expired files", cron.ok && cj.filesDeleted >= 1 && o.files_deleted_at);
  const noAuth = await fetch(`${BASE}/api/cron/cleanup`);
  check(15, "Cleanup endpoint needs the cron secret", noAuth.status === 401);
}

// AC13: forced failure retries twice, marks failed, emails Keith
{
  const c = await api("/api/lyrics", { method: "POST", body: form({ recipientName: "Failtest" }), ip: "10.0.0.9" });
  const ft = c.data.token;
  await api("/api/checkout", { method: "POST", body: { token: ft } });
  await sendWebhook(await order(ft));
  const failed = await waitFor(ft, (v) => v.status === "failed", 20000);
  const o = await order(ft);
  const alert = outbox().find((m) => /FAILED/.test(m.subject) && m.text.includes(o.id));
  check(13, "Forced failure: 3 attempts (1 + 2 retries), marked failed, Keith emailed", Boolean(failed) && o.attempts === 3 && (await events(o.id, "take_error")) === 3 && Boolean(alert), `attempts=${o.attempts}`);
}

// Promotion codes: 100% off and partial discounts start a song; an unexplained low amount does not
{
  const mk = async (name, ip) => {
    const c = await api("/api/lyrics", { method: "POST", body: form({ recipientName: name }), ip });
    await api("/api/checkout", { method: "POST", body: { token: c.data.token } });
    return c.data.token;
  };
  const freeT = await mk("Promofree", "10.0.0.21");
  await sendWebhook(await order(freeT), {
    payment_status: "no_payment_required",
    amount_total: 0,
    amount_subtotal: 2900,
    total_details: { amount_discount: 2900 },
    payment_intent: null,
  });
  const free = await waitFor(freeT, (v) => v.status === "delivered", 20000);
  const fo = await order(freeT);
  check("promo", "100%-off promo code order is delivered", Boolean(free) && fo.amount_cents === 0 && fo.stripe_payment_intent === null);

  const partT = await mk("Promopart", "10.0.0.22");
  await sendWebhook(await order(partT), { amount_total: 1900, amount_subtotal: 2900, total_details: { amount_discount: 1000 } });
  const part = await waitFor(partT, (v) => v.status === "delivered", 20000);
  check("promo", "$10-off promo code order is delivered", Boolean(part) && (await order(partT)).amount_cents === 1900);

  const badT = await mk("Promobad", "10.0.0.23");
  await sendWebhook(await order(badT), { amount_total: 100, amount_subtotal: 2900, total_details: { amount_discount: 0 } });
  await sleep(1500);
  const bo = await order(badT);
  check("promo", "Low amount with no matching discount starts nothing", ["draft", "checkout"].includes(bo.status) && bo.generations_used === 0);

  // Managed Payments: tax added on top, and a buyer paying in their own currency (Adaptive Pricing)
  const taxT = await mk("Taxontop", "10.0.0.25");
  await sendWebhook(await order(taxT), { amount_subtotal: 2900, amount_total: 3140, total_details: { amount_discount: 0, amount_tax: 240 } });
  const taxed = await waitFor(taxT, (v) => v.status === "delivered", 20000);
  check("tax", "Order with sales tax added on top is delivered", Boolean(taxed) && (await order(taxT)).amount_cents === 3140);
  const fxT = await mk("Eurobuyer", "10.0.0.26");
  await sendWebhook(await order(fxT), {
    currency: "eur", amount_subtotal: 2697, amount_total: 3263, total_details: { amount_discount: 0, amount_tax: 566 },
    currency_conversion: { source_currency: "usd", amount_subtotal: 2900, amount_total: 3509, fx_rate: "0.93" },
  });
  const fx = await waitFor(fxT, (v) => v.status === "delivered", 20000);
  check("tax", "Order paid in euros for the $29 price is delivered, logged in USD", Boolean(fx) && (await order(fxT)).amount_cents === 3509);
  const fxBadT = await mk("Eurocheap", "10.0.0.27");
  await sendWebhook(await order(fxBadT), {
    currency: "eur", amount_subtotal: 93, amount_total: 93, total_details: { amount_discount: 0 },
    currency_conversion: { source_currency: "usd", amount_subtotal: 100, amount_total: 100, fx_rate: "0.93" },
  });
  await sleep(1500);
  check("tax", "A foreign-currency session for the wrong USD price starts nothing", ["draft", "checkout"].includes((await order(fxBadT)).status));

  const fakeFreeT = await mk("Promofake", "10.0.0.24");
  await sendWebhook(await order(fakeFreeT), { payment_status: "unpaid", amount_total: 0, amount_subtotal: 2900, total_details: { amount_discount: 2900 } });
  await sleep(1500);
  check("promo", "Unpaid session starts nothing", ["draft", "checkout"].includes((await order(fakeFreeT)).status));
}

// Song packs: pay once for 3 or 5 songs, make the rest later with the pack link
{
  const draft = async (name, ip) => (await api("/api/lyrics", { method: "POST", body: form({ recipientName: name }), ip })).data.token;
  const sendEvent = async (type, object) => {
    const payload = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, object: "event", type, data: { object } });
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: WH });
    return (await fetch(`${BASE}/api/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": header }, body: payload })).status;
  };

  const p1 = await draft("Packone", "10.0.0.31");
  const co = await api("/api/checkout", { method: "POST", body: { token: p1, pack: 3 } });
  const badSize = await api("/api/checkout", { method: "POST", body: { token: p1, pack: 4 } });
  check("pack", "Checkout opens for a 3-pack and refuses other pack sizes", co.status === 200 && badSize.status === 400);
  const o1 = await order(p1);
  const meta = { order_id: o1.id, pack: "3" };
  await sendWebhook(o1, { amount_total: 2900, metadata: meta });
  await sendWebhook(o1, { amount_total: 2900, amount_subtotal: 6900, total_details: { amount_discount: 0 }, metadata: meta });
  await sleep(1500);
  const o1b = await order(p1);
  check("pack", "A 3-pack paid at $29, or $29 with no matching discount, starts nothing", ["draft", "checkout"].includes(o1b.status) && !o1b.pack_id);

  // A 100%-off promotion code on a pack: Stripe sends no_payment_required, $0 and no PaymentIntent.
  const pf = await draft("Packfree", "10.0.0.35");
  await api("/api/checkout", { method: "POST", body: { token: pf, pack: 3 } });
  const of = await order(pf);
  await sendWebhook(of, { payment_status: "no_payment_required", amount_total: 0, amount_subtotal: 6900, total_details: { amount_discount: 6900 }, payment_intent: null, metadata: { order_id: of.id, pack: "3" } });
  const freeDone = await waitFor(pf, (v) => v.status === "delivered", 20000);
  const freePack = (await sql`SELECT * FROM song_packs WHERE first_order_id = ${of.id}`)[0];
  check("pack", "A 100%-off promotion code on a 3-pack makes song 1 and the pack", Boolean(freeDone) && freePack?.songs_total === 3 && freePack?.amount_cents === 0);

  const s1 = await sendWebhook(o1, { amount_total: 6900, metadata: meta });
  const s1dup = await sendWebhook(o1, { amount_total: 6900, metadata: meta });
  const done1 = await waitFor(p1, (v) => v.status === "delivered", 20000);
  const packs = await sql`SELECT * FROM song_packs WHERE first_order_id = ${o1.id}`;
  const pk = packs[0];
  const o1c = await order(p1);
  check("pack", "Paying $69 makes song 1 and a 3-song pack (once, even if Stripe retries)", s1 === 200 && s1dup === 200 && Boolean(done1) && packs.length === 1 && pk.songs_total === 3 && pk.songs_used === 1 && o1c.pack_id === pk.id && o1c.amount_cents === 6900);
  check("pack", "Song page shows 2 of 3 songs left with the pack link", done1?.pack?.left === 2 && done1?.pack?.total === 3 && done1?.pack?.url?.endsWith(`/pack/${pk.token}`));
  const receipt = outbox().find((m) => /3-song pack/.test(m.subject) && m.text.includes(`/pack/${pk.token}`));
  const ready = outbox().find((m) => /ready/.test(m.subject) && m.text.includes(`/song/${p1}`));
  check("pack", "Buyer gets a pack email and a song-ready email, both with the pack link", Boolean(receipt) && Boolean(ready) && ready.text.includes(`/pack/${pk.token}`) && ready.text.includes("2 of 3"));
  const info = await api(`/api/pack/${pk.token}`);
  const pageHtml = await (await fetch(`${BASE}/pack/${pk.token}`)).text();
  check("pack", "Pack page shows songs left and the songs made", info.data?.left === 2 && pageHtml.includes("2 songs left") && pageHtml.includes("Packone") && pageHtml.includes(`/create?pack=${pk.token}`));

  const p2 = await draft("Packtwo", "10.0.0.32");
  const r2 = await api("/api/pack/redeem", { method: "POST", body: { token: p2, pack: pk.token } });
  const r2again = await api("/api/pack/redeem", { method: "POST", body: { token: p2, pack: pk.token } });
  const done2 = await waitFor(p2, (v) => v.status === "delivered", 20000);
  const o2 = await order(p2);
  const pkAfter2 = (await sql`SELECT * FROM song_packs WHERE id = ${pk.id}`)[0];
  check("pack", "Using a pack song makes the song with no payment, and only uses one song", r2.status === 200 && r2again.status === 200 && Boolean(done2) && o2.amount_cents === 0 && o2.pack_id === pk.id && pkAfter2.songs_used === 2 && done2.pack?.left === 1);

  const p3 = await draft("Packthree", "10.0.0.33");
  const r3 = await api("/api/pack/redeem", { method: "POST", body: { token: p3, pack: pk.token } });
  const p4 = await draft("Packfour", "10.0.0.34");
  const r4 = await api("/api/pack/redeem", { method: "POST", body: { token: p4, pack: pk.token } });
  const o4 = await order(p4);
  check("pack", "A 4th song from a 3-pack is refused and the draft stays unpaid", r3.status === 200 && r4.status === 409 && o4.status === "draft" && !o4.pack_id, r4.data?.error);
  const guess = await api("/api/pack/redeem", { method: "POST", body: { token: p4, pack: "C".repeat(43) } });
  check("pack", "A guessed pack token gets nothing", guess.status === 409 && (await api(`/api/pack/${"C".repeat(43)}`)).status === 404);
  await waitFor(p3, (v) => v.status === "delivered", 20000);

  // Refunding the pack's payment cancels unused songs
  const q1 = await draft("Packrefund", "10.0.0.35");
  await api("/api/checkout", { method: "POST", body: { token: q1, pack: 5 } });
  const qo = await order(q1);
  await sendWebhook(qo, { amount_total: 9900, metadata: { order_id: qo.id, pack: "5" } });
  await waitFor(q1, (v) => v.status === "delivered", 20000);
  const rf = await sendEvent("charge.refunded", { id: "ch_test_pack", object: "charge", refunded: true, payment_intent: `pi_test_${qo.id.slice(0, 8)}` });
  const qp = (await sql`SELECT * FROM song_packs WHERE first_order_id = ${qo.id}`)[0];
  const qInfo = await api(`/api/pack/${qp.token}`);
  const q2 = await draft("Packafter", "10.0.0.36");
  const qr = await api("/api/pack/redeem", { method: "POST", body: { token: q2, pack: qp.token } });
  check("pack", "Refunding a 5-pack cancels its unused songs", rf === 200 && qp.songs_total === 5 && Boolean(qp.voided_at) && qInfo.data?.left === 0 && qr.status === 409 && (await order(q1)).status === "refunded");

  const adminHtml = await (await fetch(`${BASE}/api/admin/orders`, { headers: { authorization: "Basic " + Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString("base64") } })).text();
  check("pack", "Order log shows pack usage", adminHtml.includes("3-pack (3/3 used)") && adminHtml.includes("5-pack (1/5 used, refunded)"));
}

// Song inputs page (for improving the lyric writer)
{
  const auth = { authorization: "Basic " + Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString("base64") };
  const no = await fetch(`${BASE}/api/admin/inputs`);
  const list = await (await fetch(`${BASE}/api/admin/inputs`, { headers: auth })).text();
  const o = await order(token);
  const one = await (await fetch(`${BASE}/api/admin/inputs?id=${o.id}`, { headers: auth })).text();
  const csv = await (await fetch(`${BASE}/api/admin/inputs?csv=1`, { headers: auth })).text();
  check("inputs", "Inputs page needs the password", no.status === 401);
  check("inputs", "Inputs page lists drafts and orders with the details typed", list.includes("Jumped on the counter and ate the whole Christmas ham") && list.includes("not paid") && list.includes("paid, re-rolled"));
  check("inputs", "One order shows every lyric version and its history", one.includes("Version 4") && one.includes("Biscuit, You Ham Thief") && one.includes("lyrics_regenerated"));
  check("inputs", "CSV export has the details and the lyrics used", csv.startsWith("created,outcome") && csv.includes("Christmas ham") && csv.includes("[Chorus]"));
}

// Order log is protected
{
  const no = await fetch(`${BASE}/api/admin/orders`);
  const yes = await fetch(`${BASE}/api/admin/orders`, {
    headers: { authorization: "Basic " + Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString("base64") },
  });
  const html = await yes.text();
  check(3, "Order log shows the paid order with its UTM source", no.status === 401 && yes.ok && html.includes("instagram") && html.includes("biscuit_ham"));
}

// Low ElevenLabs minutes alert
{
  const low = outbox().find((m) => /minutes running low/i.test(m.subject));
  check("extra", "Low ElevenLabs minutes alert email sent", Boolean(low), "needs MUSIC_MINUTES_CAP below usage + MUSIC_ALERT_MINUTES");
}

// Rate limit
{
  let last = 0;
  for (let i = 0; i < 14; i++) last = (await api("/api/lyrics", { method: "POST", body: form(), ip: "10.0.0.99" })).status;
  check("extra", "Lyric generation is rate-limited per visitor", last === 429);
}

await sql.end();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
