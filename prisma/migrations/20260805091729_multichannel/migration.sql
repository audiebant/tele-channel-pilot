-- AlterTable
CREATE SEQUENCE botconfig_id_seq;
ALTER TABLE "BotConfig" ADD COLUMN     "label" TEXT NOT NULL DEFAULT '频道',
ALTER COLUMN "id" SET DEFAULT nextval('botconfig_id_seq');
ALTER SEQUENCE botconfig_id_seq OWNED BY "BotConfig"."id";

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "channelId" INTEGER;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "BotConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;
