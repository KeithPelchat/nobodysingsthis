import type { Order } from "@/lib/db";
import { BRAND } from "@/lib/config";
import { blobStorageEnabled } from "@/lib/storage";
import { orderForShare, reactionsLive, type TestimonialSource } from "./db";

/** Share links: /song/<token>/share is the buyer's, /gift/<giftToken>/share the recipient's. */
export type Via = "song" | "gift";
export const isVia = (s: string): s is Via => s === "song" || s === "gift";
export const sourceOf = (via: Via): TestimonialSource => (via === "song" ? "buyer" : "recipient");

export const shareUrl = (via: Via, token: string) => `${BRAND.siteUrl}/${via}/${token}/share`;
export const consentUrl = (consentToken: string) => `${BRAND.siteUrl}/consent/${consentToken}`;

export const uploadMode = (): "blob" | "local" => (blobStorageEnabled() ? "blob" : "local");

/** The order behind a share API call, or null (feature off, bad link, not delivered, expired). */
export async function shareOrder(via: string, token: string): Promise<{ order: Order; via: Via; source: TestimonialSource } | null> {
  if (!isVia(via) || !(await reactionsLive())) return null;
  const source = sourceOf(via);
  const order = await orderForShare(source, token);
  return order ? { order, via, source } : null;
}
