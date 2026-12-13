-- Data protection (Act 843): consent record, public profile opt-out, account deletion marker.
ALTER TABLE "User" ADD COLUMN "consentVersion" TEXT,
                   ADD COLUMN "consentedAt" TIMESTAMP(3),
                   ADD COLUMN "profilePublic" BOOLEAN NOT NULL DEFAULT true,
                   ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "VerificationChallenge" ADD COLUMN "consentVersion" TEXT;

-- Tamper-evident audit log: sequence, bill link and hash chain.
ALTER TABLE "AuditEvent" ADD COLUMN "seq" INTEGER,
                         ADD COLUMN "billId" TEXT,
                         ADD COLUMN "hash" TEXT,
                         ADD COLUMN "prevHash" TEXT;

-- Link existing events to their bill where the target or data names one.
UPDATE "AuditEvent" a SET "billId" = b.id
  FROM "Bill" b WHERE a.target LIKE 'bill:%' AND (b.id = substring(a.target from 6) OR b.slug = substring(a.target from 6));
UPDATE "AuditEvent" a SET "billId" = c."billId"
  FROM "ChangeRequest" c WHERE a."billId" IS NULL AND a.target = 'cr:' || c.code;
UPDATE "AuditEvent" a SET "billId" = p."billId"
  FROM "Proposal" p WHERE a."billId" IS NULL AND a.target = 'proposal:' || p.id;
UPDATE "AuditEvent" a SET "billId" = b.id
  FROM "Bill" b WHERE a."billId" IS NULL AND a.data <> '{}' AND (a.data::jsonb ->> 'bill') = b.slug;

-- Chain the existing events in time order. The payload format must match auditPayload() in
-- src/lib/services/audit.ts: each field as "<byte length>:<value>;", null as "-;".
DO $$
DECLARE
  r RECORD;
  n INTEGER := 0;
  prev TEXT := NULL;
  payload TEXT;
  h TEXT;
  f TEXT;
  fields TEXT[];
BEGIN
  FOR r IN SELECT * FROM "AuditEvent" ORDER BY "createdAt", id LOOP
    n := n + 1;
    fields := ARRAY[n::text, prev, r."actorId", r.action, r.target, r.data, r."billId",
                    to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')];
    payload := '';
    FOREACH f IN ARRAY fields LOOP
      IF f IS NULL THEN payload := payload || '-;';
      ELSE payload := payload || octet_length(convert_to(f, 'UTF8'))::text || ':' || f || ';';
      END IF;
    END LOOP;
    h := encode(sha256(convert_to(payload, 'UTF8')), 'hex');
    UPDATE "AuditEvent" SET seq = n, hash = h, "prevHash" = prev WHERE id = r.id;
    prev := h;
  END LOOP;
END $$;

ALTER TABLE "AuditEvent" ALTER COLUMN "seq" SET NOT NULL,
                         ALTER COLUMN "hash" SET NOT NULL;
CREATE UNIQUE INDEX "AuditEvent_seq_key" ON "AuditEvent"("seq");
CREATE INDEX "AuditEvent_billId_seq_idx" ON "AuditEvent"("billId", "seq");
CREATE INDEX "AuditEvent_actorId_idx" ON "AuditEvent"("actorId");

-- Append-only: refuse any UPDATE or DELETE of an audit row.
CREATE OR REPLACE FUNCTION audit_event_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent is append-only: % is not allowed', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_event_append_only
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();
