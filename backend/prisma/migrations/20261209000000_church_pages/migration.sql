-- Church pages: a banner image next to the logo, and hosts can take an event off their church's page.
-- An event a church owner hosts shows on their church page unless hidden_from_church is set (all dates of a series
-- share the flag; new dates copy it).
ALTER TABLE "public"."churches" ADD COLUMN "banner_url" TEXT;
ALTER TABLE "public"."events" ADD COLUMN "hidden_from_church" BOOLEAN NOT NULL DEFAULT false;
