-- A signed-in person can verify the account they already have; the challenge is tied to that account.
ALTER TABLE "VerificationChallenge" ADD COLUMN "userId" TEXT;

CREATE INDEX "VerificationChallenge_userId_createdAt_idx" ON "VerificationChallenge"("userId", "createdAt");

-- "supportCount" now counts verified supporters only. Take out support from accounts that never verified
-- their identity. The support itself is kept, and counts again if the person verifies.
UPDATE "Proposal" p
   SET "supportCount" = GREATEST(0, p."supportCount" - s.n)
  FROM (
    SELECT s."proposalId", COUNT(*)::int AS n
      FROM "Support" s JOIN "User" u ON u.id = s."userId"
     WHERE u."verifiedAt" IS NULL
     GROUP BY s."proposalId"
  ) s
 WHERE s."proposalId" = p.id;
