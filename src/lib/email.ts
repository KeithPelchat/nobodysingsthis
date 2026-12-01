import { Resend } from "resend";
import { BRAND, mockMode } from "./config";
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

export async function sendSongReady(opts: { to: string; recipientName: string; link: string; orderId: string }) {
  const subject = `Your song for ${opts.recipientName} is ready 🎵`;
  const text = `Your custom song for ${opts.recipientName} is ready!

Listen and download it here:
${opts.link}

Giving it as a gift? On that page, tap "Send it as a gift" to get a link made for ${opts.recipientName}: they unwrap it, see your note, and hear the song.
${opts.link}#gift

The link works for 30 days, so download the MP3 to keep it.
Not quite right? The page has one free re-roll: same lyrics, a brand-new take.

Songs are written and sung by AI.

${BRAND.name}`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">
<p>Your custom song for <strong>${esc(opts.recipientName)}</strong> is ready!</p>
<p><a href="${esc(opts.link)}" style="display:inline-block;background:#e0457b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Listen and download</a></p>
<p>Giving it as a gift? <a href="${esc(opts.link)}#gift" style="color:#b92d5f;font-weight:600">Send it as a gift 🎁</a> to get a link made for ${esc(opts.recipientName)}: they unwrap it, see your note, and hear the song.</p>
<p>The link works for 30 days, so download the MP3 to keep it.<br>Not quite right? The page has one free re-roll: same lyrics, a brand-new take.</p>
<p style="color:#666;font-size:13px">Songs are written and sung by AI.<br>${esc(BRAND.name)}</p></div>`;
  await send({ to: opts.to, subject, text, html, idempotencyKey: `song-ready-${opts.orderId}` });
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
