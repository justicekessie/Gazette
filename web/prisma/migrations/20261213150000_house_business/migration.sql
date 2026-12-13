-- AlterTable
ALTER TABLE "BillIdea" ADD COLUMN     "tags" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Decision" ADD COLUMN     "decidedAs" TEXT,
ADD COLUMN     "sittingDate" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "MinorityStatement" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "joinedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "MinorityStatement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MinorityStatement_billId_idx" ON "MinorityStatement"("billId");

-- AddForeignKey
ALTER TABLE "MinorityStatement" ADD CONSTRAINT "MinorityStatement_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MinorityStatement" ADD CONSTRAINT "MinorityStatement_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

