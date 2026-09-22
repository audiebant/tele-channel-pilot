-- DropIndex
DROP INDEX "GroupReport_source_periodStart_key";

-- AlterTable
ALTER TABLE "GroupReport" ADD COLUMN     "sourceConfigId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "GroupReport_sourceConfigId_periodStart_key" ON "GroupReport"("sourceConfigId", "periodStart");

