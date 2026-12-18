-- Dedup key per bot: update_id is only unique within one bot, so two bots sharing
-- the pool must not collide on (source, externalId). Rows that predate the column
-- keep NULL (NULLs are distinct in composite uniques — they are simply not deduped).
-- DropIndex
DROP INDEX "GroupMessage_source_externalId_key";

-- AlterTable
ALTER TABLE "GroupMessage" ADD COLUMN     "sourceConfigId" BIGINT;

-- CreateIndex
CREATE INDEX "GroupMessage_sourceConfigId_sentAt_idx" ON "GroupMessage"("sourceConfigId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "GroupMessage_sourceConfigId_externalId_key" ON "GroupMessage"("sourceConfigId", "externalId");
