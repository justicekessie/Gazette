-- AI theme grouping: themes belong to a clause, carry a review status, and list the input they group.
-- Existing themes are seeded, bill-wide samples: they stay published with engine 'seed'.

-- AlterTable
ALTER TABLE "Theme" ADD COLUMN     "clauseId" TEXT,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "editedById" TEXT,
ADD COLUMN     "engine" TEXT NOT NULL DEFAULT 'seed',
ADD COLUMN     "items" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'published',
ADD COLUMN     "summary" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Existing (seeded) themes got a timestamp above; like every @updatedAt column, no default from now on.
ALTER TABLE "Theme" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "ThemeItem" (
    "themeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "quote" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ThemeItem_pkey" PRIMARY KEY ("themeId","kind","refId")
);

-- CreateIndex
CREATE INDEX "ThemeItem_kind_refId_idx" ON "ThemeItem"("kind", "refId");

-- CreateIndex
CREATE INDEX "Theme_billId_clauseId_idx" ON "Theme"("billId", "clauseId");

-- AddForeignKey
ALTER TABLE "Theme" ADD CONSTRAINT "Theme_clauseId_fkey" FOREIGN KEY ("clauseId") REFERENCES "Clause"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Theme" ADD CONSTRAINT "Theme_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Theme" ADD CONSTRAINT "Theme_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ThemeItem" ADD CONSTRAINT "ThemeItem_themeId_fkey" FOREIGN KEY ("themeId") REFERENCES "Theme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

