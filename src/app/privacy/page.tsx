import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import { BRAND, managedPayments } from "@/lib/config";
import { videoAddonEnabled } from "@/lib/video/config";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  const video = videoAddonEnabled();
  return (
    <LegalPage title="Privacy Policy" updated={video ? "December 3, 2026" : "December 1, 2026"}>
      <p>We keep this short because we collect very little.</p>
      <h2>What we collect</h2>
      <ul>
        <li>What you type into the song form: the recipient&apos;s first name or nickname, how you know them, the occasion, tone, style, voice and up to 3 details.</li>
        <li>Your email address, so we can send your song.</li>
        <li>The lyrics and the song files we make for you.</li>
        {video && (
          <li>
            If you buy a photo video: the photos you upload and the video we make from them. We shrink each photo and
            remove its hidden details (such as location) when you upload it.
          </li>
        )}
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
        review what people type into the form next to the lyrics we wrote, ourselves, to make our songs better.
        {video
          ? " For photo videos, an AI model checks each photo for safety and quality and finds where the main subject is, so we can frame it. We never identify who is in a photo or build face templates. We use your video in our own posts or ads only if you tick the separate box that allows it."
          : ""} We
        don&apos;t sell your data, and we don&apos;t put your details into advertising or analytics tools.
      </p>
      <h2>Who processes it</h2>
      <ul>
        <li>Anthropic (Claude) writes and checks the lyrics{video ? ", and checks and arranges video photos" : ""}.</li>
        <li>ElevenLabs produces the music.</li>
        <li>Stripe handles payment.</li>
        <li>Resend sends our emails.</li>
        <li>Vercel and Neon host the site, files and order records{video ? ". Vercel also makes the photo videos" : ""}.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        Song files are deleted 30 days after delivery.{" "}
        {video
          ? "Photos and photo videos are deleted with the song: 30 days after the song or the video was delivered, whichever is later. "
          : ""}
        Unpaid drafts are deleted after 30 days. Paid order records are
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
