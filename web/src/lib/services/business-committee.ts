/**
 * The Business Committee's shared workspace: one business statement per week that the Majority and
 * Minority Leaders draft together, agree and publish; and each caucus's whip notices, which only that
 * caucus's MPs and its leader can see.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canPlanBusiness, ensure, leaderCaucus } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { day } from "./sittings";

const LEADERS = ["majority_leader", "minority_leader"] as const;
async function officeOf(u: User): Promise<string | null> {
  const caucus = await leaderCaucus(u);
  return caucus ? `${caucus}_leader` : u.role === "speaker" ? "speaker" : null;
}
/** The Monday of the week a date falls in. */
export function mondayOf(s: string): Date {
  const d = day(s);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * 86_400_000);
}
/** True if the week starting on this Monday contains the last Wednesday of its month (the backbench slot). */
export function hasBackbenchSlot(monday: Date): boolean {
  const wed = new Date(monday.getTime() + 2 * 86_400_000);
  return new Date(wed.getTime() + 7 * 86_400_000).getUTCMonth() !== wed.getUTCMonth();
}

export async function statementFor(weekOf: string) {
  const s = await db.businessStatement.findUnique({ where: { weekOf: mondayOf(weekOf) } });
  return s ? { body: s.body, status: s.status, agreedBy: JSON.parse(s.agreedBy) as string[], updatedAt: s.updatedAt.toISOString(), publishedAt: s.publishedAt?.toISOString() ?? null } : null;
}

export async function saveStatement(u: User, weekOf: string, body: string) {
  ensure(await canPlanBusiness(u), "Only the House leadership can draft the business statement.");
  const text = body.replace(/\r/g, "").slice(0, 20000);
  if (text.trim().length < 30) throw new DomainError("The statement is too short.");
  const w = mondayOf(weekOf);
  const prev = await db.businessStatement.findUnique({ where: { weekOf: w } });
  if (prev?.status === "published") throw new DomainError("This week's statement is published. It can no longer change.", "conflict");
  // Any change means both Leaders must agree again.
  await db.businessStatement.upsert({ where: { weekOf: w }, create: { weekOf: w, body: text, updatedById: u.id }, update: { body: text, updatedById: u.id, status: "draft", agreedBy: "[]" } });
  await audit(u.id, "business.save", `business:${w.toISOString().slice(0, 10)}`, { occurredAt: w.toISOString() });
}

export async function agreeStatement(u: User, weekOf: string) {
  const office = await officeOf(u);
  ensure(!!office && LEADERS.includes(office as (typeof LEADERS)[number]), "Only the Majority or Minority Leader agrees the business statement.");
  const w = mondayOf(weekOf);
  const s = await db.businessStatement.findUnique({ where: { weekOf: w } });
  if (!s) throw new DomainError("Save the statement first.");
  if (s.status === "published") throw new DomainError("This statement is already published.", "conflict");
  const agreed = [...new Set([...(JSON.parse(s.agreedBy) as string[]), office!])];
  const both = LEADERS.every((l) => agreed.includes(l));
  await db.businessStatement.update({ where: { weekOf: w }, data: { agreedBy: JSON.stringify(agreed), status: both ? "agreed" : "draft" } });
  await audit(u.id, "business.agree", `business:${w.toISOString().slice(0, 10)}`, { label: office! });
  return { both };
}

export async function publishStatement(u: User, weekOf: string) {
  const office = await officeOf(u);
  ensure(office === "majority_leader" || ["clerk", "admin"].includes(u.role), "The Majority Leader presents the business statement.");
  const w = mondayOf(weekOf);
  const s = await db.businessStatement.findUnique({ where: { weekOf: w } });
  if (!s || s.status !== "agreed") throw new DomainError("Both Leaders must agree the statement before it is published.");
  await db.businessStatement.update({ where: { weekOf: w }, data: { status: "published", publishedAt: new Date() } });
  await audit(u.id, "business.publish", `business:${w.toISOString().slice(0, 10)}`, { occurredAt: w.toISOString() });
}

export async function publishedStatements(limit = 4) {
  const rows = await db.businessStatement.findMany({ where: { status: "published" }, orderBy: { weekOf: "desc" }, take: limit });
  return rows.map((r) => ({ weekOf: r.weekOf.toISOString().slice(0, 10), body: r.body }));
}

/* ---------- whip notices ---------- */
export async function issueWhip(u: User, input: { weekOf: string; text: string }) {
  const caucus = await leaderCaucus(u);
  ensure(!!caucus, "Only a caucus leader issues whip notices.");
  const text = normaliseSpace(input.text ?? "").slice(0, 3000);
  if (text.length < 10) throw new DomainError("Write the notice.");
  const n = await db.whipNotice.create({ data: { caucus: caucus!, weekOf: mondayOf(input.weekOf), text, byId: u.id, byName: u.fullName ?? "Leader" } });
  // Kept off the public record: whip notices are internal to the caucus.
  await audit(u.id, "whip.notice", `whip:${n.id}`, { label: caucus! });
  return n;
}
/** Whip notices this person may read: their own caucus's, as a verified MP or its leader. */
export async function whipsFor(u: User) {
  const lead = await leaderCaucus(u);
  const seat = await db.affiliation.findFirst({ where: { userId: u.id, kind: "mp", verifiedAt: { not: null }, revokedAt: null } });
  const caucus = lead ?? seat?.extra ?? null;
  if (!caucus) return { caucus: null, notices: [] };
  const rows = await db.whipNotice.findMany({ where: { caucus }, orderBy: { createdAt: "desc" }, take: 10 });
  return { caucus, notices: rows.map((r) => ({ id: r.id, weekOf: r.weekOf.toISOString().slice(0, 10), text: r.text, by: r.byName, at: r.createdAt.toISOString() })) };
}
