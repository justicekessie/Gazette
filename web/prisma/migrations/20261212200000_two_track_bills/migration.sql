-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "billType" TEXT NOT NULL DEFAULT 'government',
ADD COLUMN     "track" TEXT NOT NULL DEFAULT 'gazetted',
ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'public',
ALTER COLUMN "stage" DROP DEFAULT,
ALTER COLUMN "gazettedAt" DROP NOT NULL,
ALTER COLUMN "firstReadingAt" DROP NOT NULL,
ALTER COLUMN "inputOpensAt" DROP NOT NULL,
ALTER COLUMN "inputClosesAt" DROP NOT NULL;

-- Stage was an index into the old eight-stage list. Map each index to a House stage key:
-- 0 Gazetted, 1 Public input, 2-4 Committee (Committee, Drafting, Merge review), 5 Consideration,
-- 6 Passed, 7 Assent.
ALTER TABLE "Bill" ALTER COLUMN "stage" SET DATA TYPE TEXT USING (
  CASE "stage"
    WHEN 0 THEN 'gazetted'
    WHEN 1 THEN 'public_input'
    WHEN 2 THEN 'committee'
    WHEN 3 THEN 'committee'
    WHEN 4 THEN 'committee'
    WHEN 5 THEN 'consideration'
    WHEN 6 THEN 'passed'
    WHEN 7 THEN 'assent'
    ELSE 'gazetted'
  END
);
ALTER TABLE "Bill" ALTER COLUMN "stage" SET DEFAULT 'gazetted';



-- CreateTable
CREATE TABLE "Affiliation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "extra" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Affiliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sponsorship" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT,
    "role" TEXT NOT NULL,
    "invitedById" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "declinedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sponsorship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillMember" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "interest" TEXT,
    "invitedById" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageEvent" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GazetteNotice" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "documentUrl" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GazetteNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GazettementRequest" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "frozenVersion" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "clerkCheckedAt" TIMESTAMP(3),
    "committeeAdvice" TEXT,
    "article108View" TEXT,
    "decisionReason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GazettementRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillIdea" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "problem" TEXT NOT NULL,
    "proposal" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "adoptedBillId" TEXT,
    "adoptedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillIdea_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Affiliation_userId_kind_idx" ON "Affiliation"("userId", "kind");

-- CreateIndex
CREATE INDEX "Sponsorship_userId_idx" ON "Sponsorship"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Sponsorship_billId_userId_key" ON "Sponsorship"("billId", "userId");

-- CreateIndex
CREATE INDEX "BillMember_userId_idx" ON "BillMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "BillMember_billId_userId_key" ON "BillMember"("billId", "userId");

-- CreateIndex
CREATE INDEX "StageEvent_billId_occurredAt_idx" ON "StageEvent"("billId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "GazetteNotice_billId_key" ON "GazetteNotice"("billId");

-- CreateIndex
CREATE INDEX "GazettementRequest_billId_status_idx" ON "GazettementRequest"("billId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BillIdea_adoptedBillId_key" ON "BillIdea"("adoptedBillId");

-- CreateIndex
CREATE INDEX "BillIdea_status_createdAt_idx" ON "BillIdea"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Affiliation" ADD CONSTRAINT "Affiliation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affiliation" ADD CONSTRAINT "Affiliation_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillMember" ADD CONSTRAINT "BillMember_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillMember" ADD CONSTRAINT "BillMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillMember" ADD CONSTRAINT "BillMember_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageEvent" ADD CONSTRAINT "StageEvent_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageEvent" ADD CONSTRAINT "StageEvent_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GazetteNotice" ADD CONSTRAINT "GazetteNotice_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GazetteNotice" ADD CONSTRAINT "GazetteNotice_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GazettementRequest" ADD CONSTRAINT "GazettementRequest_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GazettementRequest" ADD CONSTRAINT "GazettementRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GazettementRequest" ADD CONSTRAINT "GazettementRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillIdea" ADD CONSTRAINT "BillIdea_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillIdea" ADD CONSTRAINT "BillIdea_adoptedBillId_fkey" FOREIGN KEY ("adoptedBillId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillIdea" ADD CONSTRAINT "BillIdea_adoptedById_fkey" FOREIGN KEY ("adoptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Every existing bill is gazetted. Record its notice date as a stage event so the timeline has a start.
INSERT INTO "StageEvent" ("id", "billId", "stage", "occurredAt", "note", "createdAt")
SELECT 'se_' || md5("id" || 'gazetted'), "id", 'gazetted', "gazettedAt", 'Recorded when stages moved to the two-track model', NOW()
FROM "Bill" WHERE "gazettedAt" IS NOT NULL;
