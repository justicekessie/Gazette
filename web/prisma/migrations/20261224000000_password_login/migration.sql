-- AlterTable
ALTER TABLE "User" ALTER COLUMN "verifiedAt" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PasswordLogin" (
    "userId" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "niaKey" TEXT,
    "phoneKey" TEXT NOT NULL,
    "profileEnc" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),

    CONSTRAINT "PasswordLogin_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordLogin_emailKey_key" ON "PasswordLogin"("emailKey");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordLogin_niaKey_key" ON "PasswordLogin"("niaKey");

-- AddForeignKey
ALTER TABLE "PasswordLogin" ADD CONSTRAINT "PasswordLogin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

