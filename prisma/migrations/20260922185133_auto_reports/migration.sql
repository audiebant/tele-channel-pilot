-- AlterTable
ALTER TABLE "GroupMessage" ADD COLUMN     "chatId" TEXT;

-- AlterTable
ALTER TABLE "GroupReport" ADD COLUMN     "periodEnd" TIMESTAMP(3),
ADD COLUMN     "periodStart" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SourceConfig" ADD COLUMN     "autoEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "generateAt" TEXT,
ADD COLUMN     "publishChannelId" INTEGER;

-- CreateIndex
CREATE INDEX "GroupMessage_source_chatId_sentAt_idx" ON "GroupMessage"("source", "chatId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "GroupReport_source_periodStart_key" ON "GroupReport"("source", "periodStart");


-- System author for unattended auto-publish (locked now per design.md §3.1:
-- telegramId 0 can never match a real Telegram account, so it can never log in).
INSERT INTO "User" ("telegramId", "name", "role", "locale", "updatedAt")
VALUES (0, '群报系统（自动发布）', 'EDITOR', 'zh', now())
ON CONFLICT ("telegramId") DO NOTHING;
