-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "consultationReport" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "fiscalImpact" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "legalOpinion" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "legalOpinionUrl" TEXT,
ADD COLUMN     "memorandum" TEXT NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "DraftSuggestion" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "clauseKey" TEXT,
    "kind" TEXT NOT NULL,
    "part" TEXT,
    "heading" TEXT,
    "text" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DraftSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DraftComment" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "clauseKey" TEXT,
    "suggestionId" TEXT,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DraftComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DraftSuggestion_billId_status_idx" ON "DraftSuggestion"("billId", "status");

-- CreateIndex
CREATE INDEX "DraftComment_billId_createdAt_idx" ON "DraftComment"("billId", "createdAt");

-- AddForeignKey
ALTER TABLE "DraftSuggestion" ADD CONSTRAINT "DraftSuggestion_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftSuggestion" ADD CONSTRAINT "DraftSuggestion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftComment" ADD CONSTRAINT "DraftComment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftComment" ADD CONSTRAINT "DraftComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

