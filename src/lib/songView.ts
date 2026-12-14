import { packSongsLeft, type Order, type Pack } from "./db";
import { BRAND, STYLES, type StyleKey } from "./config";
import { clipsEnabled, VIDEO_PRICE_CENTS, videoAddonEnabled } from "./video/config";
import type { Video } from "./video/db";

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
  gift: { url: string; from: string; note: string; take: number; openedAt: string | null } | null;
  /** The song pack this order came from, if any, so the buyer can make the next song. */
  pack: { url: string; left: number; total: number } | null;
  /** Photo video add-on: offer it, or link to the video page once bought. */
  video: { offer: boolean; price: string; url: string | null; status: string | null; clips: boolean } | null;
  /** Reactions and reviews (REACTIONS=1): where to share one, once the song is delivered. */
  share: { url: string } | null;
};

export const giftUrl = (giftToken: string) => `${BRAND.siteUrl}/gift/${giftToken}`;
export const packUrl = (packToken: string) => `${BRAND.siteUrl}/pack/${packToken}`;

/** What the download page may show. Never includes storage paths. */
export function songView(o: Order, pack: Pack | null = null, video: Video | null = null, share = false): SongView {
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
    gift:
      o.gift_token && !expired
        ? {
            url: giftUrl(o.gift_token),
            from: o.gift_from ?? "",
            note: o.gift_note ?? "",
            take: o.gift_take ?? 0,
            openedAt: o.gift_opened_at ? o.gift_opened_at.toISOString() : null,
          }
        : null,
    pack: pack && !pack.voided_at ? { url: packUrl(pack.token), left: packSongsLeft(pack), total: pack.songs_total } : null,
    video: songVideo(o, video, expired),
    share: share && status === "delivered" && o.takes.length ? { url: `/song/${o.token}/share` } : null,
  };
}

function songVideo(o: Order, v: Video | null, expired: boolean): SongView["video"] {
  if (!videoAddonEnabled() || expired) return null;
  if (v && v.status !== "checkout") return { offer: false, price: "", url: `${BRAND.siteUrl}/video/${v.token}`, status: v.status, clips: clipsEnabled() };
  if (o.status !== "delivered" || !o.takes.length) return null;
  return { offer: true, price: `$${(VIDEO_PRICE_CENTS / 100).toFixed(0)}`, url: null, status: null, clips: clipsEnabled() };
}

/** What the RECIPIENT's gift page may show: one chosen take, no buyer details or controls. */
export type GiftView = {
  status: "ready" | "expired" | "unavailable";
  recipientName: string;
  from: string;
  note: string;
  title: string | null;
  lyrics: Order["lyrics"];
  breakLabel: string;
  expiresAt: string | null;
  /** The photo video, once it is ready. */
  video: { url: string; poster: string | null; download: string } | null;
  /** Reactions and reviews (REACTIONS=1): the recipient's share page. */
  share: { url: string } | null;
};

export function giftView(o: Order, v: Video | null = null, share = false): GiftView {
  const take = o.gift_take ?? 0;
  const status: GiftView["status"] = isExpired(o)
    ? "expired"
    : o.status === "refunded" || !o.takes[take]
      ? "unavailable"
      : "ready";
  return {
    status,
    recipientName: o.recipient_name,
    from: o.gift_from ?? "",
    note: o.gift_note ?? "",
    title: o.lyrics?.title ?? null,
    lyrics: status === "ready" ? o.lyrics : null,
    breakLabel: STYLES[o.style as StyleKey]?.breakLabel ?? "Instrumental break",
    expiresAt: o.expires_at ? o.expires_at.toISOString() : null,
    video:
      status === "ready" && o.gift_token && v?.status === "delivered" && v.outputs["9x16"]
        ? {
            url: `/api/gift/${o.gift_token}/video`,
            poster: v.outputs["9x16"].poster ? `/api/gift/${o.gift_token}/video-poster` : null,
            download: `/api/gift/${o.gift_token}/video?download=1`,
          }
        : null,
    share: share && status === "ready" && o.gift_token ? { url: `/gift/${o.gift_token}/share` } : null,
  };
}
