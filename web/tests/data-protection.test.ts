import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { publicName } from "@/lib/domain";
import { publicProfile } from "@/lib/activity";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { completeVerification, createSession, startVerification, userForToken } from "@/lib/services/identity";
import { deleteAccount, exportAccountData, purgeStaleIdentityData, setProfileVisibility } from "@/lib/services/account";
import { audit, auditHash, publicRecord, verifyAuditChain } from "@/lib/services/audit";
import { createProposal, toggleSupport } from "@/lib/services/proposals";
import { recordStage } from "@/lib/services/clerk";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);

describe("consent at sign-up", () => {
  it("refuses a new account without consent and records the version agreed to", async () => {
    await expect(startVerification("GHA-123456789-0", "0241234567")).rejects.toThrow(/privacy notice/);
    const s = await startVerification("GHA-123456789-0", "0241234567", true);
    const r = await completeVerification(s.challengeId, s.devCode!);
    const u = await db.user.findUniqueOrThrow({ where: { id: r.userId } });
    expect(u.consentVersion).toBe(PRIVACY_NOTICE_VERSION);
    expect(u.consentedAt).toBeInstanceOf(Date);
    // A returning person who already agreed to this version need not tick the box again.
    const again = await startVerification("GHA-123456789-0", "0241234567");
    expect((await completeVerification(again.challengeId, again.devCode!)).isNew).toBe(false);
  });

  it("asks a returning person again when the notice changed", async () => {
    const s = await startVerification("GHA-123456789-0", "0241234567", true);
    const { userId } = await completeVerification(s.challengeId, s.devCode!);
    await db.user.update({ where: { id: userId }, data: { consentVersion: "2020-01-01" } });
    await expect(startVerification("GHA-123456789-0", "0241234567")).rejects.toThrow(/privacy notice/);
    const ok = await startVerification("GHA-123456789-0", "0241234567", true);
    await completeVerification(ok.challengeId, ok.devCode!);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).consentVersion).toBe(PRIVACY_NOTICE_VERSION);
  });
});

describe("public profile opt-out", () => {
  it("hides the activity page flag and audits the change", async () => {
    const u = await user();
    expect((await publicProfile(u.id))?.profilePublic).toBe(true);
    await setProfileVisibility(u.id, false);
    expect((await publicProfile(u.id))?.profilePublic).toBe(false);
    expect(await db.auditEvent.count({ where: { action: "account.profile_visibility", actorId: u.id } })).toBe(1);
  });
});

describe("export and deletion", () => {
  it("exports what we hold without the coded identifiers", async () => {
    const b = await bill();
    const u = await user("citizen", { fullName: "Akosua Mensah" });
    await createProposal(u, { billSlug: b.slug, clauseKey: "s1", type: "amend", text: "A public institution shall publish datasets within sixty days.", reason: "Ninety days is too long for most datasets." }, { useAI: false });
    const data = await exportAccountData(u.id);
    expect(data.profile.fullName).toBe("Akosua Mensah");
    expect(data.proposals).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain(u.ghanaCardHash);
    expect(JSON.stringify(data)).not.toContain(u.phoneHash);
  });

  it("anonymises the account, keeps published proposals, removes endorsements and frees the card", async () => {
    const b = await bill();
    const author = await user();
    const leaver = await user("citizen", { fullName: "Kwame Boateng" });
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees block access for poorer citizens." }, { useAI: false });
    await toggleSupport(leaver, p.id);
    const mine = await createProposal(leaver, { billSlug: b.slug, clauseKey: "s3", type: "amend", text: "The institution shall respond within fourteen days of receipt.", reason: "Thirty days is too slow." }, { useAI: false });
    const held = await db.proposal.create({ data: { billId: b.id, clauseId: mine.clauseId, authorId: leaver.id, type: "keep", reason: "x", moderation: "held" } });
    const token = await createSession(leaver.id);
    const before = (await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).supportCount;

    const r = await deleteAccount(leaver, "delete");
    expect(r).toEqual({ endorsementsRemoved: 1, votesRemoved: 0, unpublishedProposalsRemoved: 1 });

    const gone = await db.user.findUniqueOrThrow({ where: { id: leaver.id } });
    expect(gone.deletedAt).toBeInstanceOf(Date);
    expect(gone.fullName).toBeNull();
    expect(gone.ghanaCardHash).toBe(`deleted:${leaver.id}`);
    expect(publicName(gone)).toBe("Former participant");
    expect(await publicProfile(leaver.id)).toBeNull();
    expect(await userForToken(token)).toBeNull();
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).supportCount).toBe(before - 1);
    expect(await db.proposal.findUnique({ where: { id: mine.id } })).not.toBeNull();
    expect(await db.proposal.findUnique({ where: { id: held.id } })).toBeNull();
    expect(await db.auditEvent.count({ where: { action: "account.delete", actorId: leaver.id } })).toBe(1);
  });

  it("refuses without confirmation and for office holders", async () => {
    const u = await user();
    await expect(deleteAccount(u, "yes")).rejects.toThrow(/DELETE/);
    const clerk = await user("clerk");
    await expect(deleteAccount(clerk, "DELETE")).rejects.toThrow(DomainError);
    const mp = await user();
    await db.affiliation.create({ data: { userId: mp.id, kind: "mp", detail: "Ablekuma", verifiedAt: new Date(), verifiedById: clerk.id } });
    await expect(deleteAccount(mp, "DELETE")).rejects.toThrow(/Clerk's office/);
  });

  it("purges old sign-in challenges", async () => {
    await startVerification("GHA-123456789-0", "0241234567", true);
    expect((await purgeStaleIdentityData(new Date(Date.now() + 2 * 86_400_000))).challenges).toBe(1);
  });
});

describe("tamper-evident audit log", () => {
  it("chains events in order, even when written concurrently", async () => {
    const u = await user();
    await Promise.all(Array.from({ length: 12 }, (_, i) => audit(u.id, "test.event", `n:${i}`, { i })));
    const rows = await db.auditEvent.findMany({ orderBy: { seq: "asc" } });
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(await verifyAuditChain()).toMatchObject({ valid: true, count: 12 });
  });

  it("refuses updates and deletes, and detects changes made around the guard", async () => {
    const u = await user();
    await audit(u.id, "a", "t:1");
    await audit(u.id, "b", "t:2");
    await expect(db.auditEvent.updateMany({ data: { action: "z" } })).rejects.toThrow(/append-only/);
    await expect(db.auditEvent.deleteMany({})).rejects.toThrow(/append-only/);
    await db.$executeRawUnsafe(`ALTER TABLE "AuditEvent" DISABLE TRIGGER audit_event_append_only`);
    try {
      await db.$executeRawUnsafe(`UPDATE "AuditEvent" SET target = 't:9' WHERE seq = 1`);
      expect(await verifyAuditChain()).toMatchObject({ valid: false, brokenAt: 1 });
    } finally {
      await db.$executeRawUnsafe(`ALTER TABLE "AuditEvent" ENABLE TRIGGER audit_event_append_only`);
    }
  });

  it("rolls the event back with a failed transaction", async () => {
    const u = await user();
    await expect(db.$transaction(async (tx) => { await audit(u.id, "x", "t", {}, tx); throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await db.auditEvent.count()).toBe(0);
  });

  it("shows official bill actions publicly, but not on private drafts", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { gazettedAt: new Date(Date.now() - 30 * 86_400_000) } });
    const clerk = await user("clerk");
    await recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: new Date().toISOString().slice(0, 10), reference: "Votes and Proceedings No. 1" });
    const draft = await db.bill.create({ data: { slug: "secret-draft", title: "Draft", summary: "", sponsor: "", committee: "", track: "draft", visibility: "private", stage: "drafting" } });
    await audit(clerk.id, "bill.import_version", `bill:${draft.id}`, { version: "0.2" });
    const rows = await publicRecord();
    expect(rows.map((r) => r.action)).toEqual(["bill.stage"]);
    expect(rows[0].billId).toBe(b.id);
    const ev = await db.auditEvent.findFirstOrThrow({ where: { action: "bill.stage" } });
    expect(auditHash(ev)).toBe(ev.hash);
  });
});
