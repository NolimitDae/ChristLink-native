-- A song on a Community post, a profile and an event (iTunes preview metadata, checked in modules/music/song.ts):
-- { title, artist, artwork_url, preview_url, apple_url, start_ms }
ALTER TABLE "public"."community_posts" ADD COLUMN IF NOT EXISTS "song" JSONB;
ALTER TABLE "public"."profiles" ADD COLUMN IF NOT EXISTS "song" JSONB;
ALTER TABLE "public"."events" ADD COLUMN IF NOT EXISTS "song" JSONB;
