# Nobody Sings This

A $29 funny custom song gift. Buyers fill a short form, see AI-written lyrics free, edit them, pay with Stripe,
and get an AI-produced song (ElevenLabs Music v2.5) on a private download page plus an email.

## How it works

```
Landing (/) ──► Form + free lyric preview (/create) ──► Stripe Checkout ($29)
                     │  Claude writes lyrics                     │
                     │  content filter on inputs, lyrics, edits  ▼
                     ▼                                Stripe webhook (only trigger)
               draft saved in Postgres                           │
                                                                 ▼
                                    ElevenLabs Music API (1 take, up to 2 retries)
                                                                 │
                                    Private blob ──► /song/<token> page + email (30 days)
```

- **Generation is started only by the signed Stripe webhook**, never by the success URL.
- **Max 2 generations per order** (paid + one re-roll), enforced by an atomic claim and a DB `CHECK`.
- **Songs are private blobs** served through `/api/song/<token>/audio/<n>`, which checks the 256-bit token and the
  30-day expiry. A daily cron deletes expired files, fails stuck orders, and clears old drafts.
- **Content filter** = instant word lists (`src/lib/blocklists.ts`) + a Claude check (`src/lib/moderation.ts`).
- **Low-minutes alert:** after every generation and daily, the app emails `ALERT_EMAIL` when ElevenLabs music
  minutes (counted by the app against `MUSIC_MINUTES_CAP`) or account credits (from `/v1/user/subscription`) run low.
  Checkout pauses when fewer than `MUSIC_MIN_MINUTES_FOR_CHECKOUT` minutes remain, so no one pays for a song
  that can't be made.
- **Order log:** `/api/admin/orders` (HTTP Basic auth, password = `ADMIN_PASSWORD`; `?csv=1` for CSV).

## Setup (production)

1. **Neon**: create a Postgres database. Run `DATABASE_URL=... node scripts/migrate.mjs`.
2. **Vercel**: import the repo. Add a **Blob** store (private). Add the env vars from `.env.example`.
3. **Stripe**: add a webhook endpoint `https://<domain>/api/stripe/webhook` for
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`.
   Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. **Resend**: verify the sending domain (DNS records), set `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL`.
5. **ElevenLabs**: `ELEVENLABS_API_KEY`. Set `MUSIC_MINUTES_CAP` to the plan's monthly music generation minutes
   (Pro 304, Creator 62) and change it when the plan changes. Each take is about 2.3 minutes.
6. **Claude**: `ANTHROPIC_API_KEY`.
7. Set `CRON_SECRET` (Vercel sends it to the daily cron) and a long `ADMIN_PASSWORD`.

Never put real keys in the repo or in chat.

## Local development

```bash
npm install
cp .env.example .env.local     # set DATABASE_URL; MOCK_EXTERNAL=1 fakes Claude/ElevenLabs/Stripe/Resend
node scripts/migrate.mjs
npm run dev
```

With `MOCK_EXTERNAL=1` (ignored in production) emails go to `.data/outbox.jsonl` and songs to `.data/songs`.
A recipient named "Failtest" forces a music failure.

### Acceptance test

```bash
npm run build && npx next start &
set -a && . ./.env.local && set +a && node scripts/e2e.mjs
```

`.env.local` for the test also needs `STRIPE_WEBHOOK_SECRET`, `ADMIN_PASSWORD`, `CRON_SECRET`, and
`MUSIC_MINUTES_CAP=16` / `MUSIC_ALERT_MINUTES=15` to exercise the low-minutes alert.
