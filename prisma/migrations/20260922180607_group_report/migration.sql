-- CreateEnum
CREATE TYPE "GroupReportStatus" AS ENUM ('IMPORTED', 'ANALYZING', 'DRAFT_READY', 'GENERATING_IMAGE', 'IMAGE_READY', 'SUBMITTED', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "GroupMessage" (
    "id" BIGSERIAL NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "externalId" TEXT,
    "sender" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "text" TEXT NOT NULL,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupReport" (
    "id" BIGSERIAL NOT NULL,
    "status" "GroupReportStatus" NOT NULL DEFAULT 'IMPORTED',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "sourceMessageIds" JSONB NOT NULL,
    "draftJson" JSONB,
    "promptVersion" TEXT,
    "generatorVersion" TEXT,
    "channelId" INTEGER,
    "publishPostId" BIGINT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupReportImage" (
    "id" BIGSERIAL NOT NULL,
    "reportId" BIGINT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupReportImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GroupMessage_source_sentAt_idx" ON "GroupMessage"("source", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "GroupReport_publishPostId_key" ON "GroupReport"("publishPostId");

-- CreateIndex
CREATE INDEX "GroupReport_status_idx" ON "GroupReport"("status");

-- CreateIndex
CREATE INDEX "GroupReport_createdAt_idx" ON "GroupReport"("createdAt");

-- CreateIndex
CREATE INDEX "GroupReportImage_reportId_idx" ON "GroupReportImage"("reportId");

-- AddForeignKey
ALTER TABLE "GroupReportImage" ADD CONSTRAINT "GroupReportImage_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "GroupReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

