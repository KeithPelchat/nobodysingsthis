import postgres from "postgres";
import { randomBytes, createHash } from "node:crypto";

declare global {
  var __fsSql: ReturnType<typeof postgres> | undefined;
}

export function db() {
  if (!globalThis.__fsSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalThis.__fsSql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      // Neon's pooled endpoint (PgBouncer) does not support prepared statements.
      prepare: false,
      onnotice: () => {},
    });
  }
  return globalThis.__fsSql;
}

export type OrderStatus =
  | "draft"
  | "checkout"
  | "paid"
  | "generating"
  | "delivered"
  | "failed"
  | "refunded";

/**
 * Song shape (about 2 min 20 s): intro, verse 1, pre-chorus, chorus, verse 2,
 * pre-chorus (repeated), short instrumental break, chorus (repeated, key change), spoken outro.
 */
export type Lyrics = {
  title: string;
  verse1: string[];
  preChorus: string[];
  chorus: string[];
  verse2: string[];
  outro: string[];
};

export type Take = {
  round: number; // 1 = paid generation, 2 = re-roll
  index: number;
  blobPath: string;
  durationMs: number;
  createdAt: string;
};

export type Order = {
  id: string;
  token: string;
  status: OrderStatus;
  created_at: Date;
  updated_at: Date;
  paid_at: Date | null;
  delivered_at: Date | null;
  expires_at: Date | null;
  recipient_name: string;
  relationship: string;
  occasion: string;
  tone: string;
  style: string;
  voice: string;
  details: string[];
  buyer_email: string;
  utm: Record<string, string>;
  lyrics: Lyrics | null;
  lyrics_regens: number;
  lyrics_edited: boolean;
  /** Every generated version (with any hand edits saved into it). lyrics is the one in use. */
  lyrics_versions: Lyrics[];
  lyrics_version: number;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  amount_cents: number | null;
  generations_used: number;
  reroll_used: boolean;
  takes: Take[];
  music_ms_used: number;
  attempts: number;
  generating_since: Date | null;
  last_error: string | null;
  buyer_emailed_at: Date | null;
  files_deleted_at: Date | null;
  gift_token: string | null;
  gift_from: string | null;
  gift_note: string | null;
  gift_take: number | null;
  gift_updated_at: Date | null;
  gift_opened_at: Date | null;
  pack_id: string | null;
  /** First time the "film the reveal" ask was shown (reactions). Missing before the SQL runs. */
  share_prompted_at?: Date | null;
};

export type Pack = {
  id: string;
  token: string;
  buyer_email: string;
  songs_total: number;
  songs_used: number;
  amount_cents: number;
  stripe_session_id: string;
  stripe_payment_intent: string | null;
  first_order_id: string | null;
  created_at: Date;
  voided_at: Date | null;
};

export async function getPackByToken(token: string): Promise<Pack | null> {
  if (!isWellFormedToken(token)) return null;
  const rows = await db()<Pack[]>`SELECT * FROM song_packs WHERE token = ${token}`;
  return rows[0] ?? null;
}

export async function getPackById(id: string): Promise<Pack | null> {
  const rows = await db()<Pack[]>`SELECT * FROM song_packs WHERE id = ${id}`;
  return rows[0] ?? null;
}

/** Songs left in a pack. A refunded (voided) pack has none. */
export function packSongsLeft(p: Pack): number {
  return p.voided_at ? 0 : Math.max(0, p.songs_total - p.songs_used);
}

/** 32 random bytes, URL-safe. Used for draft access and the download link. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isWellFormedToken(t: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(t);
}

export async function getOrderByToken(token: string): Promise<Order | null> {
  if (!isWellFormedToken(token)) return null;
  const rows = await db()<Order[]>`SELECT * FROM orders WHERE token = ${token}`;
  return rows[0] ?? null;
}

export async function getOrderByGiftToken(giftToken: string): Promise<Order | null> {
  if (!isWellFormedToken(giftToken)) return null;
  const rows = await db()<Order[]>`SELECT * FROM orders WHERE gift_token = ${giftToken}`;
  return rows[0] ?? null;
}

export async function getOrderById(id: string): Promise<Order | null> {
  const rows = await db()<Order[]>`SELECT * FROM orders WHERE id = ${id}`;
  return rows[0] ?? null;
}

export async function logEvent(orderId: string | null, type: string, detail: Record<string, unknown> = {}) {
  try {
    await db()`INSERT INTO order_events (order_id, type, detail) VALUES (${orderId}, ${type}, ${db().json(detail as never)})`;
  } catch (e) {
    console.error("logEvent failed", type, e);
  }
}

/** Fixed-window rate limit. Returns true when the call is allowed. */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const rows = await db()<{ count: number }[]>`
    INSERT INTO rate_limits (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count`;
  return rows[0].count <= limit;
}

/** Hash an IP so we never store the raw address. */
export function hashIp(ip: string): string {
  const salt = process.env.IP_HASH_SALT || "nobodysingsthis";
  return createHash("sha256").update(salt + ip).digest("hex").slice(0, 32);
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim();
}

export async function getPackForOrder(o: Order): Promise<Pack | null> {
  return o.pack_id ? getPackById(o.pack_id) : null;
}
