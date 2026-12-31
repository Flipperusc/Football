-- Existing teams keep using the first visible photo until a cover is chosen.
ALTER TABLE "TeamSetting"
    ADD COLUMN "coverUrl" TEXT,
    ADD COLUMN "coverPhotoId" TEXT,
    ADD CONSTRAINT "TeamSetting_one_cover" CHECK ("coverUrl" IS NULL OR "coverPhotoId" IS NULL),
    ADD CONSTRAINT "TeamSetting_coverPhotoId_fkey" FOREIGN KEY ("coverPhotoId")
        REFERENCES "TeamPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
