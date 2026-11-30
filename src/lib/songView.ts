import type { Order } from "./db";
import { STYLES, type StyleKey } from "./config";

export function isExpired(o: Order): boolean {
  return Boolean(o.expires_at && o.expires_at.getTime() < Date.now()) || Boolean(o.files_deleted_at);
}

export type SongView = {
  status: "waiting_payment" | "generating" | "delivered" | "failed" | "refunded" | "expired" | "draft";
  recipientName: string;
  title: string | null;
  lyrics: Order["lyrics"];
  breakLabel: string;
  takes: { n: number; round: number; label: string }[];
  canReroll: boolean;
  rerolling: boolean;
  expiresAt: string | null;
};

/** What the download page may show. Never includes storage paths. */
export function songView(o: Order): SongView {
  const expired = isExpired(o);
  let status: SongView["status"];
  if (expired) status = "expired";
  else if (o.status === "draft") status = "draft";
  else if (o.status === "checkout") status = "waiting_payment";
  else if (o.status === "paid" || o.status === "generating") status = o.takes.length ? "delivered" : "generating";
  else status = o.status as SongView["status"];

  const takes = expired
    ? []
    : o.takes.map((t, n) => ({
        n,
        round: t.round,
        label: t.round === 1 ? `Take ${n + 1}` : `Re-roll take ${n + 1 - o.takes.filter((x) => x.round === 1).length}`,
      }));

  return {
    status,
    recipientName: o.recipient_name,
    title: o.lyrics?.title ?? null,
    lyrics: o.lyrics,
    breakLabel: STYLES[o.style as StyleKey]?.breakLabel ?? "Instrumental break",
    takes,
    canReroll: !expired && o.status === "delivered" && !o.reroll_used && o.generations_used < 2,
    rerolling: o.status === "generating" && o.takes.length > 0,
    expiresAt: o.expires_at ? o.expires_at.toISOString() : null,
  };
}
