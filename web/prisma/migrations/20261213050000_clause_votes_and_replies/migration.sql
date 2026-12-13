-- AlterTable
ALTER TABLE "Clause" ADD COLUMN     "votesFlagNote" TEXT,
ADD COLUMN     "votesFlaggedAt" TIMESTAMP(3),
ADD COLUMN     "votesFlaggedById" TEXT;

-- AlterTable
ALTER TABLE "Proposal" ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "regionUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ClauseVote" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "clauseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stance" TEXT NOT NULL,
    "reason" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'web',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClauseVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClauseVote_billId_clauseId_idx" ON "ClauseVote"("billId", "clauseId");

-- CreateIndex
CREATE INDEX "ClauseVote_clauseId_createdAt_idx" ON "ClauseVote"("clauseId", "createdAt");

-- CreateIndex
CREATE INDEX "ClauseVote_userId_idx" ON "ClauseVote"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ClauseVote_clauseId_userId_key" ON "ClauseVote"("clauseId", "userId");

-- CreateIndex
CREATE INDEX "Proposal_parentId_idx" ON "Proposal"("parentId");

-- AddForeignKey
ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClauseVote" ADD CONSTRAINT "ClauseVote_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClauseVote" ADD CONSTRAINT "ClauseVote_clauseId_fkey" FOREIGN KEY ("clauseId") REFERENCES "Clause"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClauseVote" ADD CONSTRAINT "ClauseVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
