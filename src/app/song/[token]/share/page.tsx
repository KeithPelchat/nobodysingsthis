import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import ShareFlow from "@/components/ShareFlow";
import { shareView } from "@/lib/reactions/view";

export const metadata: Metadata = { title: "Share a reaction or review", robots: { index: false, follow: false } };

export default function BuyerSharePage(props: PageProps<"/song/[token]/share">) {
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense fallback={<p className="mt-4 font-semibold">Loading…</p>}>
        <Loader params={props.params} />
      </Suspense>
    </div>
  );
}

async function Loader({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await shareView("song", token);
  if (view.status === "off") notFound();
  return <ShareFlow token={token} view={view} backHref={`/song/${token}`} />;
}
