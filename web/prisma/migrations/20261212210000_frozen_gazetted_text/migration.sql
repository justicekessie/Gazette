-- AlterTable
ALTER TABLE "Clause" ADD COLUMN "gazettedText" TEXT;

-- Freeze the text as gazetted: take each clause's wording from its bill's version 1.0 snapshot,
-- which was written at gazettement, so amendments merged since then are not mistaken for it.
UPDATE "Clause" c
SET "gazettedText" = elem->>'text'
FROM "BillVersion" v, jsonb_array_elements(v."snapshot"::jsonb) AS elem
WHERE v."billId" = c."billId" AND v."number" = '1.0' AND elem->>'key' = c."key";

-- Gazetted bills whose clause had no 1.0 snapshot entry keep their current text as the gazetted text.
UPDATE "Clause" c
SET "gazettedText" = c."text"
FROM "Bill" b
WHERE b."id" = c."billId" AND b."track" = 'gazetted' AND c."gazettedText" IS NULL;
