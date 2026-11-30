// Load balancer / container health check. No database call, so a Neon hiccup
// doesn't get healthy containers killed.
export function GET() {
  return Response.json({ ok: true });
}
