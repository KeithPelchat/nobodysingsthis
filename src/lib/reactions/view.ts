import { logEvent, type Order } from "@/lib/db";
import { REACTION_MAX_BYTES, REACTION_MAX_SECONDS, REACTION_MIN_SECONDS } from "./config";
import { orderForShare, reactionsLive, rewardForOrder, type TestimonialSource } from "./db";
import type { Via } from "./share";

/** What a share page may show. Never storage paths, never the other side's details. */
export type ShareView =
  | { status: "off" | "closed" }
  | {
      status: "open";
      via: Via;
      source: TestimonialSource;
      recipientName: string;
      from: string;
      /** This side's code, if it already earned the order's reward. */
      code: string | null;
      /** The order's reward went to the other side already. */
      rewardTaken: boolean;
      limits: { minSeconds: number; maxSeconds: number; maxBytes: number };
    };

export async function shareView(via: Via, token: string): Promise<ShareView> {
  if (!(await reactionsLive())) return { status: "off" };
  const source: TestimonialSource = via === "song" ? "buyer" : "recipient";
  const order: Order | null = await orderForShare(source, token);
  if (!order) return { status: "closed" };
  await logEvent(order.id, "share_page_opened", { source });
  const reward = await rewardForOrder(order.id);
  return {
    status: "open",
    via,
    source,
    recipientName: order.recipient_name,
    from: order.gift_from ?? "",
    code: reward && reward.source === source ? reward.reward_code : null,
    rewardTaken: Boolean(reward && reward.source !== source),
    limits: { minSeconds: REACTION_MIN_SECONDS, maxSeconds: REACTION_MAX_SECONDS, maxBytes: REACTION_MAX_BYTES },
  };
}
