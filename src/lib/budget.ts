import { db, logEvent } from "./db";
import { alertOwner } from "./email";
import { mockMode, SONG_MINUTES } from "./config";

// Low-balance warning for ElevenLabs, so Keith can upgrade before orders fail.
//
// Two signals:
// 1. Music minutes: the plan's monthly music generation cap (Creator = 62 min per
//    the Eleven Music terms). The API does not report music minutes, so we count
//    the audio we generated ourselves (take_ok events) in the current period.
// 2. Credits: GET /v1/user/subscription reports character_count / character_limit.
//
// Each alert is sent at most once per billing period.

const CAP_MIN = () => Number(process.env.MUSIC_MINUTES_CAP || "62");
const ALERT_MIN = () => Number(process.env.MUSIC_ALERT_MINUTES || "20");
const CREDIT_ALERT_FRACTION = () => Number(process.env.CREDITS_ALERT_FRACTION || "0.2");

type Subscription = {
  character_count: number;
  character_limit: number;
  next_character_count_reset_unix?: number | null;
  tier?: string;
};

async function fetchSubscription(): Promise<Subscription | null> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || mockMode()) return null;
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
      headers: { "xi-api-key": key },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as Subscription;
  } catch {
    return null;
  }
}

function periodStart(sub: Subscription | null): Date {
  if (sub?.next_character_count_reset_unix) {
    const reset = new Date(sub.next_character_count_reset_unix * 1000);
    const start = new Date(reset);
    start.setUTCMonth(start.getUTCMonth() - 1);
    return start;
  }
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function minutesUsedSince(start: Date): Promise<number> {
  const rows = await db()<{ ms: string | null }[]>`
    SELECT SUM((detail->>'durationMs')::int) AS ms FROM order_events
    WHERE type = 'take_ok' AND at >= ${start}`;
  return Number(rows[0]?.ms || 0) / 60000;
}

async function alreadyAlerted(kind: string, period: string): Promise<boolean> {
  const rows = await db()`
    SELECT 1 FROM order_events WHERE type = 'budget_alert'
      AND detail->>'kind' = ${kind} AND detail->>'period' = ${period} LIMIT 1`;
  return rows.length > 0;
}

export async function checkMusicBudget(): Promise<{ minutesUsed: number; minutesLeft: number }> {
  const sub = await fetchSubscription();
  const start = periodStart(sub);
  const period = start.toISOString().slice(0, 10);
  const used = await minutesUsedSince(start);
  const left = CAP_MIN() - used;

  if (left <= ALERT_MIN() && !(await alreadyAlerted("minutes", period))) {
    await logEvent(null, "budget_alert", { kind: "minutes", period, used, left });
    await alertOwner("ElevenLabs music minutes running low", {
      used_this_period: `${used.toFixed(1)} of ${CAP_MIN()} min`,
      left: `${Math.max(0, left).toFixed(1)} min (about ${Math.max(0, Math.floor(left / SONG_MINUTES))} songs of ${SONG_MINUTES.toFixed(1)} min)`,
      action: "Upgrade the ElevenLabs plan before orders start failing, then raise MUSIC_MINUTES_CAP in Vercel.",
    });
  }

  if (sub && sub.character_limit > 0) {
    const creditsLeft = sub.character_limit - sub.character_count;
    if (creditsLeft <= sub.character_limit * CREDIT_ALERT_FRACTION() && !(await alreadyAlerted("credits", period))) {
      await logEvent(null, "budget_alert", { kind: "credits", period, creditsLeft, limit: sub.character_limit });
      await alertOwner("ElevenLabs credits running low", {
        credits_left: `${creditsLeft.toLocaleString()} of ${sub.character_limit.toLocaleString()}`,
        tier: sub.tier ?? "unknown",
        action: "Upgrade the ElevenLabs plan or add credits.",
      });
    }
  }
  return { minutesUsed: used, minutesLeft: left };
}
