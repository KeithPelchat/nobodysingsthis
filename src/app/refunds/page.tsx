import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import { BRAND, managedPayments } from "@/lib/config";
import { videoAddonEnabled } from "@/lib/video/config";

export const metadata: Metadata = { title: "Refund policy" };

export default function Refunds() {
  return (
    <LegalPage title="Refund Policy" updated="December 1, 2026">
      <p>We want you to love your song.</p>
      <h2>1. Free re-roll first</h2>
      <p>
        If the performance isn&apos;t right, use the free re-roll on your song page. It makes a brand-new take of the same
        lyrics, and you keep the first one too.
      </p>
      <h2>2. Refund on request within 7 days</h2>
      <p>
        Still not happy? Email <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a> within 7 days of your
        purchase with your order email, and we&apos;ll refund you in full. Refunds go back to your original payment
        method and usually show up in 5 to 10 business days.
        {managedPayments() ? " Because Link is the seller of record, you can also ask for a refund through Link support." : ""}
      </p>
      <h2>3. Song packs</h2>
      <p>
        The same 7 days apply to a song pack, counted from when you bought it. A refunded pack is refunded in full and
        its unused songs are cancelled. Songs you already made keep working until their links expire.
      </p>
      {videoAddonEnabled() && (
        <>
          <h2>4. Photo videos</h2>
          <p>
            The same 7 days apply to a photo video, counted from when you bought it. If you haven&apos;t approved your
            photos yet, or we can&apos;t make your video, we refund it in full. Refunding a video doesn&apos;t affect your
            song.
          </p>
        </>
      )}
      <h2>If something goes wrong on our side</h2>
      <p>If we can&apos;t make your song, we&apos;ll refund you in full automatically. You don&apos;t need to ask.</p>
    </LegalPage>
  );
}
