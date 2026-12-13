-- Hourly limit on clause vote changes, counted per account.
ALTER TABLE "User" ADD COLUMN "voteWindowAt" TIMESTAMP(3),
ADD COLUMN "voteWindowCount" INTEGER NOT NULL DEFAULT 0;
