-- AlterTable
ALTER TABLE "Hunt"
ADD COLUMN "brandName" VARCHAR(80),
ADD COLUMN "logoUrl" TEXT,
ADD COLUMN "primaryColor" VARCHAR(16),
ADD COLUMN "hidePlatformWatermark" BOOLEAN NOT NULL DEFAULT false;
