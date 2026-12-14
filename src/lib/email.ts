import { Resend } from "resend";
import { ASK_HEADLINE, ASK_REWARD, FILM_TIPS, REWARD_PROMISE } from "./reactions/copy";
import { BRAND, mockMode } from "./config";
import { clipsEnabled } from "./video/config";
import { mkdir, appendFile } from "node:fs/promises";
import path from "node:path";

// Transactional email only: the buyer's download link and failure alerts to Keith.
// Needs RESEND_API_KEY, EMAIL_FROM (on the verified domain) and ALERT_EMAIL.

let resend: Resend | null = null;

type Mail = { to: string; subject: string; text: string; html: string; idempotencyKey?: string };

async function send(mail: Mail): Promise<void> {
  if (mockMode() || !process.env.RESEND_API_KEY) {
    // Local/dev: write to a file instead of sending.
    const dir = path.join(process.cwd(), ".data");
    await mkdir(dir, { recursive: true });
    await appendFile(
      path.join(dir, "outbox.jsonl"),
      JSON.stringify({ at: new Date().toISOString(), to: mail.to, subject: mail.subject, text: mail.text }) + "\n",
    );
    if (!mockMode()) console.warn("RESEND_API_KEY not set; email written to .data/outbox.jsonl");
    return;
  }
  if (!resend) resend = new Resend(process.env.RESEND_API_KEY);
  const from = process.env.EMAIL_FROM || `${BRAND.name} <songs@nobodysingsthis.com>`;
  const { error } = await resend.emails.send(
    { from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, replyTo: BRAND.supportEmail },
    mail.idempotencyKey ? { idempotencyKey: mail.idempotencyKey } : undefined,
  );
  if (error) throw new Error(`Resend: ${error.message}`);
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// The logo at the top of every customer email. A PNG (email apps don't show SVG), 2x for sharp
// screens, on cream so it reads in dark mode too. The alt text stands in when images are off.
function emailHeader() {
  return `<p style="margin:0 0 20px"><a href="${BRAND.siteUrl}"><img src="${BRAND.siteUrl}/brand/wordmark-email.png" width="200" height="51" alt="${BRAND.name}" style="display:block;border:0;width:200px;height:auto;font-weight:bold;font-size:20px;color:#b92d5f"></a></p>`;
}

export async function sendSongReady(opts: {
  to: string;
  recipientName: string;
  link: string;
  orderId: string;
  /** Set when the song came from a pack that still has songs left. */
  pack?: { url: string; left: number; total: number };
  /** Reactions (REACTIONS=1): the "film the reveal" ask, below the delivery content. */
  shareUrl?: string;
}) {
  const subject = `Your song for ${opts.recipientName} is ready 🎵`;
  // CAN-SPAM: the subject stays about the delivery and the ask comes after it, so the email stays transactional.
  const shareText = opts.shareUrl
    ? `
${ASK_HEADLINE} ${ASK_REWARD}
${FILM_TIPS.map((t) => `- ${t}`).join("\n")}
Share a reaction: ${opts.shareUrl}
(${REWARD_PROMISE})
`
    : "";
  const shareHtml = opts.shareUrl
    ? `<div style="border:2px dashed #e5d9c8;border-radius:16px;padding:12px 16px;margin:16px 0"><p style="margin:0 0 6px"><strong>🎥 ${esc(ASK_HEADLINE)}</strong><br>${esc(ASK_REWARD)}</p><ul style="margin:6px 0;padding-left:20px;font-size:14px">${FILM_TIPS.map((t) => `<li>${esc(t)}</li>`).join("")}</ul><p style="margin:8px 0 0"><a href="${esc(opts.shareUrl)}" style="color:#b92d5f;font-weight:600">Share a reaction</a> <span style="color:#666;font-size:13px">(${esc(REWARD_PROMISE)})</span></p></div>`
    : "";
  const p = opts.pack;
  const packText = p
    ? `\nYou have ${p.left} of ${p.total} songs left in your pack. They don't expire. Make the next one here (keep this link, it's your pack):\n${p.url}\n`
    : "";
  const packHtml = p
    ? `<p style="background:#1d1530;color:#fff8ef;padding:12px 16px;border-radius:16px">🎟️ You have <strong>${p.left} of ${p.total}</strong> songs left in your pack. They don't expire.<br><a href="${esc(p.url)}" style="color:#ffc94a;font-weight:600">Make your next song</a> (keep this link, it's your pack)</p>`
    : "";
  const text = `Your custom song for ${opts.recipientName} is ready!

Listen and download it here:
${opts.link}

Giving it as a gift? On that page, tap "Send it as a gift" to get a link made for ${opts.recipientName}: they unwrap it, see your note, and hear the song.
${opts.link}#gift

The link works for 30 days, so download the MP3 to keep it.
Not quite right? The page has one free re-roll: same lyrics, a brand-new take.
${packText}${shareText}
Songs are written and sung by AI.

${BRAND.name}`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">${emailHeader()}
<p>Your custom song for <strong>${esc(opts.recipientName)}</strong> is ready!</p>
<p><a href="${esc(opts.link)}" style="display:inline-block;background:#e0457b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Listen and download</a></p>
<p>Giving it as a gift? <a href="${esc(opts.link)}#gift" style="color:#b92d5f;font-weight:600">Send it as a gift 🎁</a> to get a link made for ${esc(opts.recipientName)}: they unwrap it, see your note, and hear the song.</p>
<p>The link works for 30 days, so download the MP3 to keep it.<br>Not quite right? The page has one free re-roll: same lyrics, a brand-new take.</p>
${packHtml}${shareHtml}
<p style="color:#666;font-size:13px">Songs are written and sung by AI.<br>${esc(BRAND.name)}</p></div>`;
  await send({ to: opts.to, subject, text, html, idempotencyKey: `song-ready-${opts.orderId}` });
}

/** Sent when a pack is bought, so the pack link reaches the buyer even if song 1 has trouble. */
export async function sendPackReceipt(opts: { to: string; total: number; url: string; recipientName: string; packId: string }) {
  const left = opts.total - 1;
  const subject = `Your ${opts.total}-song pack 🎟️`;
  const text = `Thanks for getting a ${opts.total}-song pack!

Your song for ${opts.recipientName} is being made now. We'll email you when it's ready.

You have ${left} more songs to make, whenever you like. They don't expire. Keep this link, it's your pack:
${opts.url}

${BRAND.name}`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">${emailHeader()}
<p>Thanks for getting a <strong>${opts.total}-song pack</strong>!</p>
<p>Your song for <strong>${esc(opts.recipientName)}</strong> is being made now. We'll email you when it's ready.</p>
<p>You have <strong>${left} more songs</strong> to make, whenever you like. They don't expire. Keep this link, it's your pack:</p>
<p><a href="${esc(opts.url)}" style="display:inline-block;background:#e0457b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Open my song pack</a></p>
<p style="color:#666;font-size:13px">${esc(BRAND.name)}</p></div>`;
  await send({ to: opts.to, subject, text, html, idempotencyKey: `pack-receipt-${opts.packId}` });
}

/** Alert Keith. Never throws: an alert failure must not break the order flow. */
export async function alertOwner(subject: string, lines: Record<string, unknown>) {
  const to = process.env.ALERT_EMAIL;
  const body = Object.entries(lines)
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n");
  try {
    if (!to) {
      console.error(`ALERT (ALERT_EMAIL not set): ${subject}\n${body}`);
      if (!mockMode()) return;
    }
    await send({
      to: to || "owner@example.test",
      subject: `[${BRAND.name}] ${subject}`,
      text: body,
      html: `<pre style="font-family:ui-monospace,monospace">${esc(body)}</pre>`,
    });
  } catch (e) {
    console.error("alertOwner failed", subject, e);
  }
}

/** After the $29 video payment: the private link to upload photos. */
export async function sendVideoUploadLink(opts: { to: string; recipientName: string; link: string; videoId: string }) {
  const clips = clipsEnabled();
  const what = clips ? "photos and videos" : "photos";
  const pick = clips ? "pick 8 to 30 photos and short videos (up to 5 videos)" : "pick 8 to 30 photos";
  const product = clips ? "video" : "photo video";
  const subject = `Add your ${what} for ${opts.recipientName}'s video 📸`;
  const text = `Thanks for getting the ${product}!

Next step: ${pick} for ${opts.recipientName}'s song. You'll see which one goes with which lyric line before we make it.
${opts.link}

Keep this link, it's your video page. The finished video comes about 15 minutes after you approve your ${what}.

${BRAND.name}`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">${emailHeader()}
<p>Thanks for getting the ${product}!</p>
<p>Next step: ${pick} for <strong>${esc(opts.recipientName)}</strong>'s song. You'll see which one goes with which lyric line before we make it.</p>
<p><a href="${esc(opts.link)}" style="display:inline-block;background:#e0457b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Add my ${what}</a></p>
<p>Keep this link, it's your video page. The finished video comes about 15 minutes after you approve your ${what}.</p>
<p style="color:#666;font-size:13px">${esc(BRAND.name)}</p></div>`;
  await send({ to: opts.to, subject, text, html, idempotencyKey: `video-upload-${opts.videoId}` });
}

/** The video is rendered. */
export async function sendVideoReady(opts: { to: string; recipientName: string; link: string; videoId: string; gift: boolean }) {
  const subject = `Your video for ${opts.recipientName} is ready 🎬`;
  const giftLine = opts.gift
    ? `It's also on ${opts.recipientName}'s gift page now, with a "Watch the video" button.`
    : `Sending the song as a gift? The gift link will show the video too.`;
  const text = `Your photo video for ${opts.recipientName} is ready!

Watch and download it here (phone size and TV size):
${opts.link}

${giftLine}
The link works until the song's link expires, so download the video to keep it.

${BRAND.name}`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">${emailHeader()}
<p>Your photo video for <strong>${esc(opts.recipientName)}</strong> is ready!</p>
<p><a href="${esc(opts.link)}" style="display:inline-block;background:#e0457b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Watch and download</a></p>
<p>${esc(giftLine)}<br>The link works until the song's link expires, so download the video to keep it.</p>
<p style="color:#666;font-size:13px">${esc(BRAND.name)}</p></div>`;
  await send({ to: opts.to, subject, text, html, idempotencyKey: `video-ready-${opts.videoId}` });
}
