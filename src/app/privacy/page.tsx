import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import { BRAND, managedPayments } from "@/lib/config";
import { clipsEnabled, videoAddonEnabled } from "@/lib/video/config";
import { reactionsFlag } from "@/lib/reactions/config";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  const video = videoAddonEnabled();
  const clips = clipsEnabled();
  const reactions = reactionsFlag();
  return (
    <LegalPage title="Privacy Policy" updated="December 21, 2026">
      <p>We keep this short because we collect very little.</p>
      <h2>What we collect</h2>
      <ul>
        <li>What you type into the song form: the recipient&apos;s first name or nickname, how you know them, the occasion, tone, style, voice and up to 3 details.</li>
        <li>Your email address, so we can send your song.</li>
        <li>The lyrics and the song files we make for you.</li>
        {video && (
          <li>
            {clips
              ? "If you buy a photo video: the photos and short videos you upload and the video we make from them. We shrink each photo and remove its hidden details (such as location) when you upload it. From each video you upload we keep only the first few seconds, without its sound or hidden details, and delete the original."
              : "If you buy a photo video: the photos you upload and the video we make from them. We shrink each photo and remove its hidden details (such as location) when you upload it."}
          </li>
        )}
        {reactions && (
          <li>
            If you share a reaction or review: the video (with its sound), your rating and words, the display name and
            occasion you give, the boxes you tick, and the names of people who sign the consent link. We remove a
            video&apos;s location and other hidden details when you upload it.
          </li>
        )}
        <li>Which ad or post brought you here (campaign tags in the link), so we know which videos work.</li>
        <li>
          Anonymous visit counts: which pages are viewed, the site that sent you, and your country, device and browser
          type. Vercel Web Analytics counts these without cookies and without identifying you, and we strip private song
          and gift links before anything is counted.
        </li>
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
          ? ` For photo videos, an AI model checks each photo${clips ? ", and a few frames from each uploaded video," : ""} for safety and quality and finds where the main subject is, so we can frame it. We never identify who is in a photo or build face templates. We use your video in our own posts or ads only if you tick the separate box that allows it.`
          : ""}
        {reactions
          ? " For reaction videos, an AI model looks at a few frames to check the video is safe to show, whether a person is in it, and whether anyone looks under 18. It never identifies who is in a video or builds face templates. We show reactions and reviews only where you, and the people in them, agreed."
          : ""} We
        don&apos;t sell your data, and we don&apos;t put your details into advertising or analytics tools. Visit counts
        never include what you type or your email.
      </p>
      <h2>Who processes it</h2>
      <ul>
        <li>
          Anthropic (Claude) writes and checks the lyrics{video ? ", and checks and arranges video photos" : ""}
          {reactions ? ", and checks reaction videos and reviews" : ""}.
        </li>
        <li>ElevenLabs produces the music.</li>
        <li>Stripe handles payment{reactions ? " and makes free-song codes" : ""}.</li>
        <li>Resend sends our emails.</li>
        <li>Vercel and Neon host the site, files and order records{video ? ". Vercel also makes the photo videos" : ""}. Vercel also counts visits.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        Song files are deleted 30 days after delivery.{" "}
        {video
          ? "Photos and photo videos are deleted with the song: 30 days after the song or the video was delivered, whichever is later. "
          : ""}
        {reactions
          ? "Reactions, reviews and thank-you notes you didn't allow us to show are deleted 30 days after you share them. Ones you allowed us to show are kept until you, or someone in the video, withdraws; then we delete the video and keep only a note of where we had used it. "
          : ""}
        Unpaid drafts are deleted after 30 days. Paid order records are
        kept as long as we need them for accounting and tax.
      </p>
      <h2>Your choices</h2>
      <p>
        Email <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a> to see or delete your data{reactions ? ", or to withdraw a reaction or review (people in a video can also withdraw from their consent link)" : ""}. Please don&apos;t
        submit sensitive information about anyone.
      </p>
    </LegalPage>
  );
}
