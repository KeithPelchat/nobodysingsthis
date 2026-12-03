import { after } from "next/server";
import { z } from "zod";
import { errorJson, json } from "@/lib/http";
import { alertOwner } from "@/lib/email";
import { runVideoJob } from "@/lib/video/job";

export const maxDuration = 800;

// POST { videoId } with Authorization: Bearer $CRON_SECRET. Starts a queued video in its own
// invocation (used for the automatic retry and the admin page's Retry and Release buttons).
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return errorJson("Unauthorized", 401);
  const parsed = z.object({ videoId: z.string().uuid() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorJson("Bad request", 400);
  const { videoId } = parsed.data;
  after(async () => {
    try {
      await runVideoJob(videoId);
    } catch (e) {
      console.error("runVideoJob crashed", e);
      await alertOwner("Video job crashed", { video: videoId, error: String(e) });
    }
  });
  return json({ started: true });
}
