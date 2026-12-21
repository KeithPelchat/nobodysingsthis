"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/react";
import { redactAnalyticsUrl } from "@/lib/analyticsUrl";

function beforeSend(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: redactAnalyticsUrl(event.url) };
}

/**
 * Counts page visits with Vercel Web Analytics (no cookies, nothing that identifies a person).
 * The plain React version is used on purpose: the Next.js version also sends the raw path,
 * which would include song and gift tokens. Here every URL passes through beforeSend first.
 */
export default function SiteAnalytics() {
  return <Analytics beforeSend={beforeSend} />;
}
