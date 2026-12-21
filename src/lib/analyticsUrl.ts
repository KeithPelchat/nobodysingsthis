// Page-visit counting (Vercel Web Analytics) must never see a private link.
// Song, gift, video, pack and consent pages are opened with a secret token in the path,
// and the create page can carry a draft or pack token in its query. This keeps only the
// shape of the page and the campaign (utm_*) tags, so a counted visit can't open anything.

/** Path prefixes whose next segment is a secret token. */
const TOKEN_PREFIXES = ["song", "gift", "video", "pack", "consent"];

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

/** "/song/abc123/share?draft=x&utm_source=ig" -> "/song/[token]/share?utm_source=ig" (same origin). */
export function redactAnalyticsUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw.split(/[?#]/)[0];
  }
  const parts = url.pathname.split("/");
  for (let i = 1; i < parts.length - 1; i++) {
    if (TOKEN_PREFIXES.includes(parts[i]) && parts[i + 1]) {
      parts[i + 1] = "[token]";
      i++;
    }
  }
  const kept = new URLSearchParams();
  for (const k of UTM_KEYS) {
    const v = url.searchParams.get(k);
    if (v) kept.set(k, v.slice(0, 200));
  }
  const query = kept.toString();
  return `${url.origin}${parts.join("/")}${query ? `?${query}` : ""}`;
}
