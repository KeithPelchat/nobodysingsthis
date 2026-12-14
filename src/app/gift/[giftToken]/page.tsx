import { reactionsLive } from "@/lib/reactions/db";
import { getVideoForOrder } from "@/lib/video/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getOrderByGiftToken } from "@/lib/db";
import { giftView } from "@/lib/songView";
import GiftReveal from "@/components/GiftReveal";

export async function generateMetadata(props: PageProps<"/gift/[giftToken]">): Promise<Metadata> {
  const { giftToken } = await props.params;
  const order = await getOrderByGiftToken(giftToken);
  const robots = { index: false, follow: false };
  if (!order) return { title: "A gift for you", robots };
  const title = `🎁 A song for ${order.recipient_name}`;
  const description = order.gift_from ? `From ${order.gift_from}. Tap to unwrap.` : "Tap to unwrap.";
  return { title, description, robots, openGraph: { title, description, type: "website" } };
}

export default function GiftPage(props: PageProps<"/gift/[giftToken]">) {
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense
        fallback={
          <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 text-center shadow-[0_6px_0_var(--ink)]">
            <p className="font-semibold">Wrapping your gift…</p>
          </div>
        }
      >
        <GiftLoader params={props.params} />
      </Suspense>
    </div>
  );
}

async function GiftLoader({ params }: { params: Promise<{ giftToken: string }> }) {
  const { giftToken } = await params;
  const order = await getOrderByGiftToken(giftToken);
  if (!order) notFound();
  return <GiftReveal giftToken={giftToken} view={giftView(order, await getVideoForOrder(order.id), await reactionsLive())} />;
}
