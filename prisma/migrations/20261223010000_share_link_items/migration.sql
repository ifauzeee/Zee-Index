-- AlterTable: contents of a shared collection, so they live as long as the link
ALTER TABLE "ShareLink" ADD COLUMN "items" JSONB;
