-- Nobody Sings This schema. Safe to run more than once.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token              text NOT NULL UNIQUE,            -- unguessable; used for the draft API and the download link
  status             text NOT NULL DEFAULT 'draft',   -- draft | checkout | paid | generating | delivered | failed | refunded
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  paid_at            timestamptz,
  delivered_at       timestamptz,
  expires_at         timestamptz,                     -- download link stops working after this

  -- form choices
  recipient_name     text NOT NULL,
  relationship       text NOT NULL,
  occasion           text NOT NULL,
  tone               text NOT NULL,
  style              text NOT NULL,
  voice              text NOT NULL,
  details            jsonb NOT NULL DEFAULT '[]',
  buyer_email        text NOT NULL,
  utm                jsonb NOT NULL DEFAULT '{}',

  -- lyrics
  lyrics             jsonb,
  lyrics_regens      int NOT NULL DEFAULT 0,          -- regenerations after the first draft (max 3)
  lyrics_edited      boolean NOT NULL DEFAULT false,

  -- payment
  stripe_session_id  text UNIQUE,
  stripe_payment_intent text,
  amount_cents       int,

  -- generation
  generations_used   int NOT NULL DEFAULT 0,          -- paid generation + re-roll; hard max 2
  reroll_used        boolean NOT NULL DEFAULT false,
  takes              jsonb NOT NULL DEFAULT '[]',
  music_ms_used      int NOT NULL DEFAULT 0,          -- audio milliseconds generated (API cost proxy)
  attempts           int NOT NULL DEFAULT 0,          -- ElevenLabs calls made, including retries
  generating_since   timestamptz,
  last_error         text,
  buyer_emailed_at   timestamptz,
  files_deleted_at   timestamptz,

  CONSTRAINT generations_cap CHECK (generations_used BETWEEN 0 AND 2),
  CONSTRAINT regen_cap CHECK (lyrics_regens BETWEEN 0 AND 3)
);

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
CREATE INDEX IF NOT EXISTS orders_pi_idx ON orders (stripe_payment_intent);

CREATE TABLE IF NOT EXISTS order_events (
  id        bigserial PRIMARY KEY,
  order_id  uuid REFERENCES orders(id) ON DELETE CASCADE,
  at        timestamptz NOT NULL DEFAULT now(),
  type      text NOT NULL,
  detail    jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events (order_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          text NOT NULL,
  window_start timestamptz NOT NULL,
  count        int NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

-- Gift link (added Dec 2026). The recipient's page uses gift_token, never the buyer's token.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_token      text UNIQUE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_from       text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_note       text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_take       int;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_updated_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_opened_at  timestamptz;

-- Song packs (added Dec 2026): 3 or 5 songs paid up front, made over time.
CREATE TABLE IF NOT EXISTS song_packs (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token                 text NOT NULL UNIQUE,          -- unguessable; the buyer's pack link
  buyer_email           text NOT NULL,
  songs_total           int NOT NULL,
  songs_used            int NOT NULL DEFAULT 0,
  amount_cents          int NOT NULL,
  stripe_session_id     text NOT NULL UNIQUE,
  stripe_payment_intent text,
  first_order_id        uuid REFERENCES orders(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  voided_at             timestamptz,                   -- set when the pack is refunded
  CONSTRAINT pack_songs_cap CHECK (songs_used BETWEEN 0 AND songs_total)
);
CREATE INDEX IF NOT EXISTS song_packs_pi_idx ON song_packs (stripe_payment_intent);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pack_id uuid REFERENCES song_packs(id);
CREATE INDEX IF NOT EXISTS orders_pack_idx ON orders (pack_id);

-- Lyric versions (added Dec 2026): every generated version, so the buyer can go back to an earlier one.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS lyrics_versions jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS lyrics_version  int   NOT NULL DEFAULT 0;

-- Photo video add-on (added Dec 2026): one $29 video per song order, made from the buyer's photos.
CREATE TABLE IF NOT EXISTS videos (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  token                 text NOT NULL UNIQUE,          -- unguessable; the buyer's video page /video/<token>
  -- checkout | paid (uploading) | analyzing | storyboard | queued | rendering | held | delivered | failed | refunded
  status                text NOT NULL DEFAULT 'checkout',
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  stripe_session_id     text UNIQUE,
  stripe_payment_intent text,
  amount_cents          int,
  paid_at               timestamptz,
  photos                jsonb NOT NULL DEFAULT '[]',   -- [{id, path, thumb, w, h, bytes, at}]
  analysis              jsonb,                         -- Claude's per-photo flags, subject boxes, proposed order
  storyboard            jsonb,                         -- {order: [photo ids], take, captions}
  ad_optin              boolean NOT NULL DEFAULT false,
  rights_ok_at          timestamptz,                   -- buyer ticked "my photos, nothing explicit"
  approved_at           timestamptz,
  render_attempts       int NOT NULL DEFAULT 0,
  rendering_since       timestamptz,
  release_checks        boolean NOT NULL DEFAULT false, -- Keith reviewed a hold: render without stopping again
  held_reason           text,
  timing                jsonb,                         -- line times and the take's transcript (for review)
  outputs               jsonb NOT NULL DEFAULT '{}',   -- {"9x16": {path, poster, bytes}, "16x9": {...}}
  last_error            text,
  delivered_at          timestamptz,
  buyer_emailed_at      timestamptz,
  files_deleted_at      timestamptz,
  CONSTRAINT video_render_cap CHECK (render_attempts BETWEEN 0 AND 4)
);
CREATE INDEX IF NOT EXISTS videos_status_idx ON videos (status);
CREATE INDEX IF NOT EXISTS videos_pi_idx ON videos (stripe_payment_intent);
