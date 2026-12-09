-- One photo on a Community post (stored on R2 under posts/<author>/). A post can be photo-only, so body may be ''.
ALTER TABLE "public"."community_posts" ADD COLUMN IF NOT EXISTS "image_url" TEXT;
