-- AlterTable
ALTER TABLE "GazettementRequest" ADD COLUMN     "article108Clear" BOOLEAN,
ADD COLUMN     "article108Flags" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "clerkCheckedById" TEXT,
ADD COLUMN     "clerkNote" TEXT;

-- AlterTable
ALTER TABLE "Sponsorship" ADD COLUMN     "signedOffAt" TIMESTAMP(3),
ADD COLUMN     "signedOffVersion" TEXT;

