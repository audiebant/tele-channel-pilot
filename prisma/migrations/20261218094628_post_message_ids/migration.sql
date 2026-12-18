/*
  Warnings:

  - You are about to drop the column `telegramMessageId` on the `Post` table. All the data in the column will be lost.
  - Added the required column `telegramMessageIds` to the `Post` table without a default value.
*/

-- The single message id becomes the list of every message a publish created (an album is N messages).
ALTER TABLE "Post" ADD COLUMN "telegramMessageIds" BIGINT[] DEFAULT ARRAY[]::BIGINT[];

-- Backfill first: every post that is on Telegram keeps the message it has there.
UPDATE "Post" SET "telegramMessageIds" = ARRAY["telegramMessageId"] WHERE "telegramMessageId" IS NOT NULL;

ALTER TABLE "Post" DROP COLUMN "telegramMessageId";
