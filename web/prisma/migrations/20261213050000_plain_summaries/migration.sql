-- Plain-language summaries move from Clause.plain to their own table, with review status, the engine
-- that drafted them and a hash of the text they summarise (so an amended clause shows its summary as out of date).

-- CreateTable
CREATE TABLE "PlainSummary" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "clauseId" TEXT,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "engine" TEXT NOT NULL,
    "model" TEXT,
    "sourceHash" TEXT NOT NULL,
    "editedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlainSummary_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlainSummary_clauseId_key" ON "PlainSummary"("clauseId");
CREATE INDEX "PlainSummary_billId_status_idx" ON "PlainSummary"("billId", "status");
-- At most one whole-bill summary per bill (clause summaries are already unique by clauseId).
CREATE UNIQUE INDEX "PlainSummary_bill_level_key" ON "PlainSummary"("billId") WHERE "clauseId" IS NULL;

ALTER TABLE "PlainSummary" ADD CONSTRAINT "PlainSummary_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlainSummary" ADD CONSTRAINT "PlainSummary_clauseId_fkey" FOREIGN KEY ("clauseId") REFERENCES "Clause"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlainSummary" ADD CONSTRAINT "PlainSummary_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PlainSummary" ADD CONSTRAINT "PlainSummary_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep the summaries already published: they were checked by a person, so they carry over as approved.
INSERT INTO "PlainSummary" ("id", "billId", "clauseId", "text", "status", "engine", "sourceHash", "approvedAt", "updatedAt")
SELECT 'ps_' || c."id", c."billId", c."id", c."plain", 'approved', 'human',
       encode(sha256(convert_to(c."text", 'UTF8')), 'hex'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Clause" c WHERE c."plain" IS NOT NULL AND btrim(c."plain") <> '';

ALTER TABLE "Clause" DROP COLUMN "plain";
