import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { createProposal, toggleSupport } from "@/lib/services/proposals";
import { openChangeRequest, runChecks } from "@/lib/services/drafting";
import { decideChangeRequest, respondToProposal } from "@/lib/services/merge";
import { appointDrafter, revokeAppointment } from "@/lib/services/appointments";
import { verifyChain } from "@/lib/services/versions";
import { completeVerification, startVerification, userForToken } from "@/lib/services/identity";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);

const NEW_FEES = "A public institution shall not charge a fee for access to a dataset published under section 1.";

async function setup() {
  const b = await bill();
  const citizen = await user();
  const drafter = await user("citizen", { title: "MP" });
  const clerk = await user("clerk");
  const speaker = await user("speaker");
  await appointDrafter(speaker, { userId: drafter.id, billSlug: b.slug, days: 30 });
  return { b, citizen, drafter, clerk, speaker };
}

describe("identity", () => {
  it("verifies a Ghana Card with an OTP and creates one account per card", async () => {
    const s = await startVerification("GHA-123456789-0", "024 123 4567", true);
    expect(s.devCode).toMatch(/^\d{6}$/);
    await expect(completeVerification(s.challengeId, "000000" === s.devCode ? "111111" : "000000")).rejects.toThrow(DomainError);
    const r = await completeVerification(s.challengeId, s.devCode!);
    expect(r.isNew).toBe(true);
    expect((await userForToken(r.token))?.id).toBe(r.userId);

    const again = await startVerification("GHA123456789 0", "+233 24 123 4567", true);
    const r2 = await completeVerification(again.challengeId, again.devCode!);
    expect(r2.isNew).toBe(false);
    expect(r2.userId).toBe(r.userId);
    expect(await db.user.count()).toBe(1);
  });
  it("stores only hashes of card and phone numbers", async () => {
    const s = await startVerification("GHA-123456789-0", "0241234567", true);
    await completeVerification(s.challengeId, s.devCode!);
    const u = await db.user.findFirstOrThrow();
    expect(JSON.stringify(u)).not.toContain("123456789");
    expect(JSON.stringify(u)).not.toContain("0241234567");
  });
  it("rejects malformed and unknown cards", async () => {
    await expect(startVerification("12345", "0241234567", true)).rejects.toThrow(/Ghana Card number/);
    await expect(startVerification("GHA-999999999-9", "0241234567", true)).rejects.toThrow(/could not verify/);
  });
  it("locks a challenge after too many wrong codes", async () => {
    const s = await startVerification("GHA-123456789-0", "0241234567", true);
    const wrong = s.devCode === "999999" ? "888888" : "999999";
    for (let i = 0; i < 5; i++) await expect(completeVerification(s.challengeId, wrong)).rejects.toThrow();
    await expect(completeVerification(s.challengeId, s.devCode!)).rejects.toThrow(/Too many attempts/);
  });
});

describe("proposals and support", () => {
  it("creates a proposal with the author's own support", async () => {
    const { b, citizen } = await setup();
    const p = await createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees lock out students and journalists." });
    expect(p.supportCount).toBe(1);
    expect(p.text).toBe("");
  });
  it("validates input", async () => {
    const { b, citizen } = await setup();
    await expect(createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "short" })).rejects.toThrow(/reason/);
    await expect(createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "amend", text: "", reason: "A good long reason here." })).rejects.toThrow(/wording/);
    await expect(createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "repeal", reason: "A good long reason here." })).rejects.toThrow(/Choose/);
  });
  it("blocks proposals when input is closed and from officials", async () => {
    const closed = await bill({ open: false });
    const { citizen, clerk, b } = await setup();
    await expect(createProposal(citizen, { billSlug: closed.slug, clauseKey: "s2", type: "keep", reason: "Keep this clause please." })).rejects.toThrow(/closed/);
    await expect(createProposal(clerk, { billSlug: b.slug, clauseKey: "s2", type: "keep", reason: "Keep this clause please." })).rejects.toThrow(/Officials/);
  });
  it("counts one support per person and toggles it off", async () => {
    const { b, citizen } = await setup();
    const p = await createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees lock out students and journalists." });
    const other = await user();
    expect(await toggleSupport(other, p.id)).toEqual({ supported: true, count: 2 });
    expect(await toggleSupport(other, p.id)).toEqual({ supported: false, count: 1 });
    expect(await toggleSupport(citizen, p.id)).toEqual({ supported: false, count: 0 });
  });
});

describe("drafting and merge", () => {
  it("counts an insertion as adopted in full when the clause now contains it", async () => {
    const { b, citizen, drafter, clerk } = await setup();
    const INSERTED = "(3) A fee waiver applies to schools and libraries.";
    const p = await createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "insert", text: INSERTED, reason: "Schools cannot afford data fees at all." });
    const before = (await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s2" } })).text;
    const run = await runChecks(drafter, b.slug, "s2", `${before} ${INSERTED}`, { useAI: false });
    const cr = await openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: `${before} ${INSERTED}`, rationale: "Adds the waiver citizens asked for.", checkRunId: run.checkRunId, proposalIds: [p.id] });
    await decideChangeRequest(clerk, { crCode: cr.code, outcome: "adopted", reason: "Adopted as proposed by a citizen." });
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("adopted");
  });
  it("runs the full flow: checks → change request → merge → new hash-chained version", async () => {
    const { b, citizen, drafter, clerk } = await setup();
    const p = await createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "amend", text: NEW_FEES, reason: "Open data should be free for everyone." });

    const run = await runChecks(drafter, b.slug, "s2", NEW_FEES, { useAI: false });
    expect(run.engine).toBe("rules");
    expect(run.flags[0].level).toBe("ok");

    const cr = await openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: NEW_FEES, rationale: "Responds to citizen proposals on fees.", checkRunId: run.checkRunId, proposalIds: [p.id] });
    expect(cr.code).toBe("CR-101");

    const res = await decideChangeRequest(clerk, { crCode: cr.code, outcome: "adopted", reason: "Adopted to keep published data free." });
    expect(res.version).toBe("1.1");
    const clause = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s2" } });
    expect(clause.text).toBe(NEW_FEES);
    // The text as gazetted (v1.0) never changes: merges build the working draft.
    expect(clause.gazettedText).toMatch(/may charge a reasonable fee/);
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("adopted");
    expect((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).currentVersion).toBe("1.1");
    expect(await verifyChain(db, b)).toEqual({ valid: true });
  });

  it("requires checks on the exact final text", async () => {
    const { b, drafter } = await setup();
    const run = await runChecks(drafter, b.slug, "s2", NEW_FEES, { useAI: false });
    await expect(openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: NEW_FEES + " Extra words added.", rationale: "A rationale that is long enough.", checkRunId: run.checkRunId, proposalIds: [] })).rejects.toThrow(/Run the AI checks/);
  });

  it("only appointed drafters can draft, and revocation removes access", async () => {
    const { b, citizen, speaker, drafter } = await setup();
    await expect(runChecks(citizen, b.slug, "s2", NEW_FEES, { useAI: false })).rejects.toThrow(/not appointed/);
    const a = await db.appointment.findFirstOrThrow({ where: { userId: drafter.id } });
    await revokeAppointment(speaker, a.id);
    await expect(runChecks(drafter, b.slug, "s2", NEW_FEES, { useAI: false })).rejects.toThrow(/not appointed/);
  });

  it("enforces separation of duties and single decisions", async () => {
    const { b, clerk, drafter } = await setup();
    const run = await runChecks(clerk, b.slug, "s2", NEW_FEES, { useAI: false });
    const cr = await openChangeRequest(clerk, { billSlug: b.slug, clauseKey: "s2", newText: NEW_FEES, rationale: "Clerk drafted change for testing.", checkRunId: run.checkRunId, proposalIds: [] });
    await expect(decideChangeRequest(clerk, { crCode: cr.code, outcome: "adopted", reason: "Adopting my own change." })).rejects.toThrow(/you wrote/);
    await expect(decideChangeRequest(drafter, { crCode: cr.code, outcome: "adopted", reason: "Drafters cannot merge." })).rejects.toThrow(/committee chair/);
    const clerk2 = await user("clerk");
    await decideChangeRequest(clerk2, { crCode: cr.code, outcome: "not_adopted", reason: "Current wording is preferred." });
    await expect(decideChangeRequest(clerk2, { crCode: cr.code, outcome: "adopted", reason: "Second decision attempt." })).rejects.toThrow(/already been decided/);
  });

  it("rejects merging a stale change request", async () => {
    const { b, drafter, clerk } = await setup();
    const run1 = await runChecks(drafter, b.slug, "s2", NEW_FEES, { useAI: false });
    const cr1 = await openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: NEW_FEES, rationale: "First change to fees clause.", checkRunId: run1.checkRunId, proposalIds: [] });
    const other = "A public institution shall not charge a fee for any dataset under section 1.";
    const run2 = await runChecks(drafter, b.slug, "s2", other, { useAI: false });
    const cr2 = await openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: other, rationale: "Second change to fees clause.", checkRunId: run2.checkRunId, proposalIds: [] });
    await decideChangeRequest(clerk, { crCode: cr1.code, outcome: "adopted", reason: "Adopted the first change." });
    await expect(decideChangeRequest(clerk, { crCode: cr2.code, outcome: "adopted", reason: "Adopting the second change." })).rejects.toThrow(/changed since/);
  });

  it("records direct responses to proposals in the decision log", async () => {
    const { b, citizen, clerk } = await setup();
    const p = await createProposal(citizen, { billSlug: b.slug, clauseKey: "s3", type: "keep", reason: "Thirty days is reasonable." });
    await respondToProposal(clerk, p.id, "not_adopted", "Outside the scope of this Bill.");
    expect((await db.decision.findFirstOrThrow()).targetRef).toBe(p.id);
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("not_adopted");
  });

  it("detects tampering with a version snapshot", async () => {
    const { b } = await setup();
    const v = await db.billVersion.findFirstOrThrow({ where: { billId: b.id } });
    await db.billVersion.update({ where: { id: v.id }, data: { snapshot: v.snapshot.replace("ninety", "nine") } });
    expect(await verifyChain(db, b)).toEqual({ valid: false, brokenAt: "1.0" });
  });

  it("writes an audit trail", async () => {
    const { b, citizen } = await setup();
    await createProposal(citizen, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees lock out students and journalists." });
    const actions = (await db.auditEvent.findMany()).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["appointment.create", "proposal.create"]));
  });
});
