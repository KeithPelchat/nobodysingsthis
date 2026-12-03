import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import { BRAND, managedPayments } from "@/lib/config";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="December 1, 2026">
      <p>We keep this short because we collect very little.</p>
      <h2>What we collect</h2>
      <ul>
        <li>What you type into the song form: the recipient&apos;s first name or nickname, how you know them, the occasion, tone, style, voice and up to 3 details.</li>
        <li>Your email address, so we can send your song.</li>
        <li>The lyrics and the song files we make for you.</li>
        <li>Which ad or post brought you here (campaign tags in the link), so we know which videos work.</li>
        <li>
          {managedPayments()
            ? "Payment details and your billing address (needed for sales tax) are collected by Stripe and Link, not us. We receive only payment status and amount."
            : "Payment details are collected by Stripe, not us. We receive only payment status and amount."}
        </li>
      </ul>
      <h2>How we use it</h2>
      <p>
        To make and deliver your song, answer support requests, prevent abuse and keep basic business records. We also
        review what people type into the form next to the lyrics we wrote, ourselves, to make our songs better. We
        don&apos;t sell your data, and we don&apos;t put your details into advertising or analytics tools.
      </p>
      <h2>Who processes it</h2>
      <ul>
        <li>Anthropic (Claude) writes and checks the lyrics.</li>
        <li>ElevenLabs produces the music.</li>
        <li>Stripe handles payment.</li>
        <li>Resend sends our emails.</li>
        <li>Vercel and Neon host the site, files and order records.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        Song files are deleted 30 days after delivery. Unpaid drafts are deleted after 30 days. Paid order records are
        kept as long as we need them for accounting and tax.
      </p>
      <h2>Your choices</h2>
      <p>
        Email <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a> to see or delete your data. Please don&apos;t
        submit sensitive information about anyone.
      </p>
    </LegalPage>
  );
}
