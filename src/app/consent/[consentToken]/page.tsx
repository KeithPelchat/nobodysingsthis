import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import ConsentForm from "@/components/ConsentForm";
import { getByConsentToken, reactionsLive } from "@/lib/reactions/db";
import { getOrderById } from "@/lib/db";

export const metadata: Metadata = { title: "OK to share this video?", robots: { index: false, follow: false } };

export default function ConsentPage(props: PageProps<"/consent/[consentToken]">) {
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense fallback={<p className="mt-4 font-semibold">Loading…</p>}>
        <Loader params={props.params} />
      </Suspense>
    </div>
  );
}

async function Loader({ params }: { params: Promise<{ consentToken: string }> }) {
  const { consentToken } = await params;
  if (!(await reactionsLive())) notFound();
  const t = await getByConsentToken(consentToken);
  if (!t || t.kind !== "video" || t.files_deleted_at || ["uploading", "rejected"].includes(t.status)) notFound();
  const order = await getOrderById(t.order_id);
  return (
    <ConsentForm
      token={consentToken}
      recipientName={order?.recipient_name ?? ""}
      canWatch={t.safety?.safety === "ok"}
      withdrawn={t.status === "withdrawn"}
      signers={t.subject_consents.filter((s) => !s.withdrawn_at).length}
    />
  );
}
