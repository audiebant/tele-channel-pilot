-- CreateTable
CREATE TABLE "Template" (
    "id" BIGSERIAL NOT NULL,
    "label" TEXT NOT NULL,
    "contentJson" JSONB NOT NULL,
    "mediaJson" JSONB NOT NULL,
    "buttonsJson" JSONB,
    "authorId" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Template_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Template_authorId_idx" ON "Template"("authorId");

-- AddForeignKey
ALTER TABLE "Template" ADD CONSTRAINT "Template_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
