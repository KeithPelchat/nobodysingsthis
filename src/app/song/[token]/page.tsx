import { getVideoForOrder } from "@/lib/video/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getOrderByToken, getPackForOrder } from "@/lib/db";
import { markShareAsked, reactionsLive } from "@/lib/reactions/db";
import { songView } from "@/lib/songView";
import SongStatus from "@/components/SongStatus";

export const metadata: Metadata = { title: "Your song", robots: { index: false, follow: false } };

export default function SongPage(props: PageProps<"/song/[token]">) {
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense
        fallback={
          <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">
            <p className="font-semibold">Loading your song…</p>
          </div>
        }
      >
        <SongLoader params={props.params} />
      </Suspense>
    </div>
  );
}

async function SongLoader({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = await getOrderByToken(token);
  if (!order) notFound();
  const share = await reactionsLive();
  const view = songView(order, await getPackForOrder(order), await getVideoForOrder(order.id), share);
  if (view.share && !order.share_prompted_at) await markShareAsked(order.id, "song_page");
  return <SongStatus token={token} initial={view} />;
}
