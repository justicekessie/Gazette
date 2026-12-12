-- Moderation console: claims, escalation and returns to the author.
ALTER TABLE "Proposal" ADD COLUMN "claimedById" TEXT;
ALTER TABLE "Proposal" ADD COLUMN "claimedAt" TIMESTAMP(3);
ALTER TABLE "Proposal" ADD COLUMN "escalatedAt" TIMESTAMP(3);
ALTER TABLE "Proposal" ADD COLUMN "escalationNote" TEXT;
ALTER TABLE "Proposal" ADD COLUMN "escalatedById" TEXT;
ALTER TABLE "Proposal" ADD COLUMN "resubmissions" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_claimedById_fkey" FOREIGN KEY ("claimedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Proposal_moderation_idx" ON "Proposal"("moderation");
