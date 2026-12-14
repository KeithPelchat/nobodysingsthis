import { activeSigners, type Testimonial } from "./db";

export const SCOPES = ["site", "site_social", "site_social_ads"] as const;
export type Scope = (typeof SCOPES)[number];
export const SCOPE_RANK: Record<Scope, number> = { site: 1, site_social: 2, site_social_ads: 3 };
export const SCOPE_LABEL: Record<Scope, string> = { site: "site", site_social: "site + social", site_social_ads: "site + social + ads" };

/**
 * The widest use the consents allow, or null with the reason. Uploader's boxes cap it; a video
 * also needs at least one on-camera signature (each signer's scope caps it too), and a video where
 * anyone looks under 18 is never used in marketing (Keith, Dec 14).
 */
export function maxScope(t: Testimonial): { scope: Scope | null; why: string } {
  if (t.safety?.safety === "minor_sexual") return { scope: null, why: "never shown (see runbook)" };
  if (!t.marketing_ok_at || !t.marketing_scope) return { scope: null, why: "uploader didn't allow showing it" };
  let scope: Scope = t.marketing_scope;
  if (t.kind === "video") {
    if (t.minors_present) return { scope: null, why: "someone looks under 18: kept out of marketing" };
    const signers = activeSigners(t);
    if (!signers.length) return { scope: null, why: "no on-camera signature yet" };
    if (signers.some((s) => s.scope !== "site_social_ads") && scope === "site_social_ads") scope = "site_social";
  }
  return { scope, why: "" };
}

