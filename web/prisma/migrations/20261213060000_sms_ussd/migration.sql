-- CreateTable
CREATE TABLE "PhoneContact" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "phoneEnc" TEXT NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsSubscription" (
    "contactId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closingReminderAt" TIMESTAMP(3),

    CONSTRAINT "SmsSubscription_pkey" PRIMARY KEY ("contactId","billId")
);

-- CreateTable
CREATE TABLE "SmsOutbox" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "phoneEnc" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "providerId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "SmsOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UssdSession" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "lastDigest" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UssdSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhoneContact_phoneHash_key" ON "PhoneContact"("phoneHash");

-- CreateIndex
CREATE INDEX "SmsSubscription_billId_idx" ON "SmsSubscription"("billId");

-- CreateIndex
CREATE INDEX "SmsOutbox_status_createdAt_idx" ON "SmsOutbox"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SmsOutbox_phoneHash_idx" ON "SmsOutbox"("phoneHash");

-- CreateIndex
CREATE INDEX "UssdSession_phoneHash_idx" ON "UssdSession"("phoneHash");

-- CreateIndex
CREATE INDEX "UssdSession_updatedAt_idx" ON "UssdSession"("updatedAt");

-- AddForeignKey
ALTER TABLE "SmsSubscription" ADD CONSTRAINT "SmsSubscription_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "PhoneContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsSubscription" ADD CONSTRAINT "SmsSubscription_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

