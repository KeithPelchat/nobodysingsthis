import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import ShareFlow from "@/components/ShareFlow";
import { shareView } from "@/lib/reactions/view";

export const metadata: Metadata = { title: "Share a reaction or say thanks", robots: { index: false, follow: false } };

export default function RecipientSharePage(props: PageProps<"/gift/[giftToken]/share">) {
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense fallback={<p className="mt-4 font-semibold">Loading…</p>}>
        <Loader params={props.params} />
      </Suspense>
    </div>
  );
}

async function Loader({ params }: { params: Promise<{ giftToken: string }> }) {
  const { giftToken } = await params;
  const view = await shareView("gift", giftToken);
  if (view.status === "off") notFound();
  return <ShareFlow token={giftToken} view={view} backHref={`/gift/${giftToken}`} />;
}
