-- CreateTable
CREATE TABLE "SourceConfig" (
    "id" BIGSERIAL NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'telegram-bot',
    "botTokenEnc" BYTEA NOT NULL,
    "secretToken" TEXT NOT NULL,
    "chatId" TEXT,
    "groupTitle" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "registeredAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceConfig_secretToken_key" ON "SourceConfig"("secretToken");

-- CreateIndex
CREATE INDEX "SourceConfig_source_enabled_idx" ON "SourceConfig"("source", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "GroupMessage_source_externalId_key" ON "GroupMessage"("source", "externalId");

