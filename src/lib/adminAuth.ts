import { timingSafeEqual } from "node:crypto";

/** HTTP Basic auth for admin pages: any username, ADMIN_PASSWORD (12+ characters). */
export function adminAuthorized(req: Request): boolean {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw || pw.length < 12) return false;
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  const decoded = Buffer.from(h.slice(6), "base64").toString();
  const given = Buffer.from(decoded.slice(decoded.indexOf(":") + 1));
  const want = Buffer.from(pw);
  return given.length === want.length && timingSafeEqual(given, want);
}

export function adminChallenge(realm: string): Response {
  return new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": `Basic realm="${realm}"`, "Cache-Control": "no-store" },
  });
}
