import type { Metadata } from "next";
import Link from "next/link";
import LegalPage from "@/components/LegalPage";
import { BRAND, managedPayments, TAX_BEHAVIOR } from "@/lib/config";
import { CLIP_MAX, CLIP_MAX_SECONDS, clipsEnabled, videoAddonEnabled } from "@/lib/video/config";
import { reactionsFlag } from "@/lib/reactions/config";

export const metadata: Metadata = { title: "Terms" };
const OWNER = process.env.NEXT_PUBLIC_LEGAL_NAME || BRAND.name;

export default function Terms() {
  const video = videoAddonEnabled();
  const clips = clipsEnabled();
  const reactions = reactionsFlag();
  return (
    <LegalPage title="Terms of Service" updated={reactions ? "December 15, 2026" : clips ? "December 14, 2026" : video ? "December 3, 2026" : "December 1, 2026"}>
      <p>
        These terms cover your use of {BRAND.name} (&ldquo;we&rdquo;, &ldquo;us&rdquo;), operated by {OWNER}. By
        ordering a song you agree to them.
      </p>
      <h2>What we sell</h2>
      <p>
        A custom song made from details you give us. Lyrics are written with AI and the music and vocals are produced
        by AI. You see and approve the lyrics before you pay. After payment you get a private page with your song as
        an MP3 (one take, plus one free re-roll) and the lyrics. The page and files are available for 30 days.
      </p>
      {video && (
        <>
          <h2>Photo videos</h2>
          <p>
            After your song is ready you can buy a photo video for $29 USD. You upload 8 to 30 photos
            {clips
              ? ` and short videos (up to ${CLIP_MAX} videos; we use the first ${CLIP_MAX_SECONDS} seconds of each, without its sound)`
              : ""}
            , approve which {clips ? "photo or video" : "photo"} goes with which part of the song, and we make an MP4
            video in phone and TV sizes, usually within about 15 minutes. By uploading, you confirm the{" "}
            {clips ? "photos and videos" : "photos"} are yours or you have permission to use them, and that none are
            explicit, violent or hateful. We may hold a video for a person to
            review, refuse uploads that break these rules, and report illegal content to the authorities. You keep the
            rights you have in your uploads; you give us permission to use them only to make and deliver your video, and,
            only if you tick the separate box, to show the finished video in our own posts and ads. To have a photo or
            video taken down, email us.
          </p>
        </>
      )}
      {reactions && (
        <>
          <h2 id="reactions">Reactions and reviews</h2>
          <p>
            You can share a reaction video, a written review or, if someone sent you a song, a thank-you note. When you
            share one, you confirm that you filmed it or the person who did said you could share it, and that everyone
            who can be recognized in it is 18 or older and agreed, or that you are the parent or guardian of anyone under 18.
          </p>
          <p>
            You keep your rights in what you share. You give us a free, non-exclusive, worldwide license to show it, with
            the display name you gave, only where you agreed: on our website and in our social media posts, and in our ads
            only if you ticked that box. We may trim or crop a video, but we never change its meaning or alter it with AI,
            and we never change the words of a review except to shorten it with &ldquo;&hellip;&rdquo;. Anyone in a video
            can say yes or no from the link the person who shared it sends them. We only show a video once the people we
            can recognize in it have agreed, and we keep videos where anyone looks under 18 out of our marketing.
          </p>
          <p>
            We may decline anything that is off-topic, has profanity or slurs, shares private information, is spam, or
            isn&apos;t about us, and we apply those reasons the same way to good and bad reviews. You, or anyone in a
            video, can withdraw it at any time from the consent link or by emailing us: we stop any new use and remove it
            from our website and accounts. We can&apos;t recall copies other people have already shared.
          </p>
          <p>
            <strong>Free-song code.</strong> When you share a reaction video that passes our basic checks (at least 10
            seconds long, a person can be seen, the required boxes are ticked, and nothing in it is unsafe), we give you a
            code for one free $29 song. It&apos;s for sharing, not for what anyone says or how they react. There is one
            code per song order. It can be used once, expires 60 days after we give it, has no cash value, and can&apos;t
            be combined with another code. Written reviews and thank-you notes don&apos;t get a code.
          </p>
        </>
      )}
      <h2>What you can do with your song</h2>
      <p>
        You may download, keep, play and share your song for personal use, including as a gift and on social media.
        You may not resell it, register it with a music distribution or royalty service, or claim it was performed by
        a real artist.
      </p>
      <h2>What you agree not to submit</h2>
      <ul>
        <li>Slurs, hateful content, sexual content, threats or anything about self-harm.</li>
        <li>Claims that a real person committed a crime, or anything defamatory.</li>
        <li>Drug references.</li>
        <li>Names of real artists, bands, songwriters or song titles, or requests to imitate a real performer.</li>
        <li>Private information about someone else beyond a first name or nickname.</li>
      </ul>
      <p>We filter requests and may refuse or cancel (and refund) an order that breaks these rules.</p>
      <h2>AI output</h2>
      <p>
        Songs are generated by AI. Each one is made new for your order, and results vary: pronunciation, timing and
        style may not be perfect. That&apos;s why every order includes a free re-roll and our{" "}
        <Link href="/refunds">refund policy</Link>. See <Link href="/ai">About our AI</Link> for more.
      </p>
      <h2>Payment</h2>
      <p>
        The price is $29 USD per song, or $69 USD for a 3-song pack and $99 USD for a 5-song pack.
        {video ? " A photo video is $29 USD per song." : ""}{" "}
        {managedPayments()
          ? "Your purchase is sold and charged by Link (part of Stripe), the seller of record, which handles sales tax, VAT and payment disputes. Link sends your receipt."
          : "Stripe charges you when you check out."}{" "}
        We never see or store your card details. The first song in a pack is made right away; you
        make the others whenever you like from your pack link, and they don&apos;t expire. Each pack song works like a
        single song, including its free re-roll and 30-day download link.
        {TAX_BEHAVIOR === "inclusive"
          ? "Prices include any applicable sales tax or VAT, and may be shown in your local currency."
          : "Prices may be shown in your local currency, and applicable sales tax or VAT may be added where required."}
      </p>
      <h2>Availability and liability</h2>
      <p>
        We work hard to deliver every song within minutes, but we don&apos;t guarantee delivery times. To the extent the
        law allows, our total liability for any order is limited to the amount you paid for it.
      </p>
      <h2>Changes and contact</h2>
      <p>
        We may update these terms; the version on this page when you order applies to that order. Questions:{" "}
        <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>.
      </p>
    </LegalPage>
  );
}
