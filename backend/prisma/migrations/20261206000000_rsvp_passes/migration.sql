-- RSVP passes: every RSVP gets a short door code (shown as a QR) the host can scan to check the guest in.
-- The volatile default fills a different code into each existing row.
ALTER TABLE "public"."rsvps"
    ADD COLUMN "code" TEXT NOT NULL DEFAULT upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    ADD COLUMN "checked_in_at" TIMESTAMPTZ(6),
    ADD COLUMN "checked_in_by" UUID;

CREATE INDEX "idx_rsvps_event_code" ON "public"."rsvps"("event_id", "code");
