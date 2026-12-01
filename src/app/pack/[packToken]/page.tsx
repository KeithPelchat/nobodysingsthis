import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, getPackByToken, packSongsLeft, type Order } from "@/lib/db";

export const metadata: Metadata = { title: "Your song pack", robots: { index: false, follow: false } };

export default function PackPage(props: PageProps<"/pack/[packToken]">) {
  return (
    <div className="mx-auto max-w-xl px-4 pb-12">
      <Suspense
        fallback={
          <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">
            <p className="font-semibold">Loading your pack…</p>
          </div>
        }
      >
        <PackLoader params={props.params} />
      </Suspense>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = {
  paid: "Being made",
  generating: "Being made",
  delivered: "Ready",
  failed: "We're fixing it",
  refunded: "Refunded",
};

async function PackLoader({ params }: { params: Promise<{ packToken: string }> }) {
  const { packToken } = await params;
  const pack = await getPackByToken(packToken);
  if (!pack) notFound();
  const songs = await db()<Pick<Order, "token" | "recipient_name" | "status" | "occasion">[]>`
    SELECT token, recipient_name, status, occasion FROM orders
    WHERE pack_id = ${pack.id} ORDER BY paid_at`;
  const left = packSongsLeft(pack);

  return (
    <>
      <div className="mt-2 rounded-3xl border-2 border-ink bg-card p-5 shadow-[0_6px_0_var(--ink)]">
        <p className="text-sm font-semibold text-pink-dark">🎟️ Your {pack.songs_total}-song pack</p>
        {pack.voided_at ? (
          <>
            <h1 className="font-display mt-1 text-3xl font-bold">This pack was refunded</h1>
            <p className="mt-2 text-muted">Songs you already made still work until their links expire.</p>
          </>
        ) : (
          <>
            <h1 className="font-display mt-1 text-3xl font-bold">
              {left === 0 ? "You've used every song" : `${left} song${left === 1 ? "" : "s"} left`}
            </h1>
            <p className="mt-2 text-muted">
              {left === 0
                ? "Thanks for making so many songs! You can always buy another one."
                : "Make them whenever you like. Your pack songs don't expire. Bookmark this page or keep the email we sent."}
            </p>
            <Link href={left > 0 ? `/create?pack=${pack.token}` : "/create"} className="btn-primary mt-5 w-full text-lg">
              {left > 0 ? "🎵 Make your next song" : "🎵 Make another song"}
            </Link>
          </>
        )}
        <div className="mt-4 flex justify-center gap-1.5" aria-label={`${pack.songs_used} of ${pack.songs_total} songs used`}>
          {Array.from({ length: pack.songs_total }, (_, i) => (
            <span
              key={i}
              className={`h-3 w-8 rounded-full border-2 border-ink ${i < pack.songs_used ? "bg-pink" : "bg-cream"}`}
            />
          ))}
        </div>
      </div>

      {songs.length > 0 && (
        <section className="mt-6" aria-labelledby="pack-songs">
          <h2 id="pack-songs" className="font-display text-xl font-bold">
            Songs from this pack
          </h2>
          <ul className="mt-2 space-y-2">
            {songs.map((s) => (
              <li key={s.token}>
                <Link
                  href={`/song/${s.token}`}
                  className="flex items-center justify-between rounded-2xl border-2 border-ink bg-card px-4 py-3 font-semibold"
                >
                  <span>
                    🎵 For {s.recipient_name}
                    <span className="ml-2 text-sm font-normal text-muted">{s.occasion}</span>
                  </span>
                  <span className="text-sm text-muted">{STATUS_LABEL[s.status] ?? s.status} ›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
