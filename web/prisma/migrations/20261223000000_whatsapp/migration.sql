-- CreateTable
CREATE TABLE "WhatsAppPreference" (
    "userId" TEXT NOT NULL,
    "phoneEnc" TEXT NOT NULL,
    "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "through" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppPreference_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "WhatsAppPreference" ADD CONSTRAINT "WhatsAppPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

