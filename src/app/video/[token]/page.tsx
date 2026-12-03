import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getVideoWithOrder } from "@/lib/video/db";
import { videoView } from "@/lib/video/view";
import VideoFlow from "@/components/VideoFlow";

export const metadata: Metadata = { title: "Your photo video", robots: { index: false, follow: false } };

export default function VideoPage(props: PageProps<"/video/[token]">) {
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense
        fallback={
          <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">
            <p className="font-semibold">Loading your video…</p>
          </div>
        }
      >
        <VideoLoader params={props.params} />
      </Suspense>
    </div>
  );
}

async function VideoLoader({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await getVideoWithOrder(token);
  if (!found) notFound();
  return <VideoFlow token={token} initial={videoView(found.video, found.order)} />;
}
