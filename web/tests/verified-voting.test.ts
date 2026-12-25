import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { User } from "@prisma/client";
import { db } from "@/lib/db";
import { deleteAccount } from "@/lib/services/account";
import { billVoteResults, castClauseVote, clauseVoteReasons, clearClauseVote } from "@/lib/services/clause-votes";
import { completeAccountVerification, completeVerification, startAccountVerification, startVerification } from "@/lib/services/identity";
import { register } from "@/lib/services/passwords";
import { createProposal, createReply, toggleSupport } from "@/lib/services/proposals";
import { billReport } from "@/lib/services/report";
import { dashboard, homeBills } from "@/lib/queries";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);
const noAI = { useAI: false };
const CARD = "GHA-123456789-0", PHONE = "0241234567";
let n = 0;

/** An account made the way a stranger makes one: with the sign-up form. */
async function signUp() {
  n++;
  const id = await register({
    firstName: "Fake", lastName: "Person", dob: "1990-01-01", region: "Ashanti", constituency: "Asokwa",
    phone: `024${String(1000000 + n)}`, email: `fake${n}@example.org`, password: "sample-long-password", consent: "on",
  });
  return fresh(id);
}
const fresh = (id: string) => db.user.findUniqueOrThrow({ where: { id } });
async function verify(u: User, card = CARD) {
  const s = await startAccountVerification(u.id, card, PHONE);
  await completeAccountVerification(u.id, s.challengeId, s.devCode!);
  return fresh(u.id);
}
const count = async (id: string) => (await db.proposal.findUniqueOrThrow({ where: { id } })).supportCount;
const propose = (u: User, slug: string) => createProposal(u, { billSlug: slug, clauseKey: "s1", type: "keep", reason: "This duty is needed now." }, noAI);

describe("accounts that are not verified", () => {
  it("cannot vote or add support, but can propose and reply without adding to any count", async () => {
    const b = await bill();
    const fake = await signUp();
    const p = await propose(await user(), b.slug);
    await expect(castClauseVote(fake, { billSlug: b.slug, clauseKey: "s1", stance: "support" })).rejects.toThrow(/Verify your identity/);
    await expect(toggleSupport(fake, p.id)).rejects.toThrow(/Verify your identity/);
    expect(await db.clauseVote.count()).toBe(0);
    expect(await count(p.id)).toBe(1);
    expect(await count((await propose(fake, b.slug)).id)).toBe(0);
    expect(await count((await createReply(fake, { proposalId: p.id, text: "I agree with this." }, noAI)).id)).toBe(0);
    expect((await homeBills())[0].participants).toBe(1);
    expect((await dashboard()).kpis.citizens).toBe(1);
    expect((await dashboard()).regions.reduce((s, r) => s + r.n, 0)).toBe(1);
    expect((await billReport(b.slug, null))!.totals.supporters).toBe(1);
  });

  it("have votes stored earlier left out of results, until they verify, and can withdraw them", async () => {
    const b = await bill();
    const fake = await signUp();
    const clause = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s1" } });
    await db.clauseVote.create({ data: { billId: b.id, clauseId: clause.id, userId: fake.id, stance: "support", reason: "An uncounted reason" } });
    const total = async () => { const r = (await billVoteResults(b.slug))!; return [r.participants, r.clauses[0].total]; };
    expect(await total()).toEqual([0, 0]);
    expect(await clauseVoteReasons(await user("clerk"), b.slug, "s1")).toEqual([]);
    await verify(fake);
    expect(await total()).toEqual([1, 1]);
    const other = await signUp();
    await db.clauseVote.create({ data: { billId: b.id, clauseId: clause.id, userId: other.id, stance: "oppose" } });
    expect((await clearClauseVote(other, { billSlug: b.slug, clauseKey: "s1" })).removed).toBe(true);
  });
});

describe("verifying an account", () => {
  it("lets the person vote and support, and counts their earlier support once", async () => {
    const b = await bill();
    const fake = await signUp();
    const own = await propose(fake, b.slug);
    const u = await verify(fake);
    expect(u.verifiedAt).not.toBeNull();
    expect(u.region).toBe("Ashanti");
    expect(await count(own.id)).toBe(1);
    expect((await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" })).changed).toBe(true);
    const p = await propose(await user(), b.slug);
    expect(await toggleSupport(u, p.id)).toEqual({ supported: true, count: 2 });
    expect(await toggleSupport(u, p.id)).toEqual({ supported: false, count: 1 });
    await expect(startAccountVerification(u.id, CARD, PHONE)).rejects.toThrow(/already verified/);
  });

  it("accepts a card for one account only, even when two finish at the same time", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const [sa, sb] = [await startAccountVerification(a.id, CARD, PHONE), await startAccountVerification(b.id, CARD, PHONE)];
    const r = await Promise.allSettled([completeAccountVerification(a.id, sa.challengeId, sa.devCode!), completeAccountVerification(b.id, sb.challengeId, sb.devCode!)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(String((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/already verified on another/);
    expect(await db.user.count({ where: { verifiedAt: { not: null } } })).toBe(1);
  });

  it("ties a code to the account that asked for it, and never signs anyone in with it", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const s = await startAccountVerification(a.id, CARD, PHONE);
    await expect(completeAccountVerification(b.id, s.challengeId, s.devCode!)).rejects.toThrow(/expired/);
    await expect(completeVerification(s.challengeId, s.devCode!)).rejects.toThrow(/expired/);
    const signIn = await startVerification("GHA-123456789-1", PHONE, true);
    await expect(completeAccountVerification(a.id, signIn.challengeId, signIn.devCode!)).rejects.toThrow(/expired/);
    expect((await fresh(a.id)).verifiedAt).toBeNull();
  });

  it("limits guesses, including parallel ones, and requests for codes", async () => {
    const a = await signUp();
    const s = await startAccountVerification(a.id, CARD, PHONE);
    const wrong = s.devCode === "000000" ? "111111" : "000000";
    await Promise.allSettled(Array.from({ length: 8 }, () => completeAccountVerification(a.id, s.challengeId, wrong)));
    await expect(completeAccountVerification(a.id, s.challengeId, s.devCode!)).rejects.toThrow(/Too many attempts/);
    for (let i = 0; i < 4; i++) await startAccountVerification(a.id, CARD, PHONE);
    await expect(startAccountVerification(a.id, CARD, PHONE)).rejects.toThrow(/wait/);
  });
});

describe("support counts", () => {
  it("stay right when an unverified account with old support is closed", async () => {
    const b = await bill();
    const p = await propose(await user(), b.slug);
    const fake = await signUp();
    await db.support.create({ data: { proposalId: p.id, userId: fake.id } }); // stored before the rule, not counted
    await deleteAccount(fake, "DELETE");
    expect(await count(p.id)).toBe(1);
  });

  it("are corrected by the migration, which keeps the support itself", async () => {
    const b = await bill();
    const p = await propose(await user(), b.slug);
    const fake = await signUp();
    await db.support.create({ data: { proposalId: p.id, userId: fake.id } });
    await db.proposal.update({ where: { id: p.id }, data: { supportCount: 2 } });
    const sql = readFileSync("prisma/migrations/20261225000000_count_verified_only/migration.sql", "utf8");
    await db.$executeRawUnsafe(sql.slice(sql.indexOf('UPDATE "Proposal"')));
    expect(await count(p.id)).toBe(1);
    expect(await db.support.count({ where: { proposalId: p.id } })).toBe(2);
  });
});
