-- Giving links on church pages: [{ "label": "Tithe.ly", "url": "https://..." }], at most 3, set by the church owner
ALTER TABLE "churches" ADD COLUMN "giving_links" JSONB NOT NULL DEFAULT '[]'::jsonb;
