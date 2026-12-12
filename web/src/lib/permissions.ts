import type { Bill, User } from "@prisma/client";
import { db } from "./db";
import { STAGE_PUBLIC_INPUT } from "./domain";
import { DomainError } from "./errors";

type U = Pick<User, "id" | "role"> | null | undefined;

export function isOfficial(u: U) {
  return !!u && (u.role === "clerk" || u.role === "speaker" || u.role === "moderator" || u.role === "admin");
}

/** Public input is open while the bill is at the public-input stage and before the window closes. */
export function inputOpen(bill: Pick<Bill, "stage" | "inputOpensAt" | "inputClosesAt">, now = new Date()) {
  return bill.stage === STAGE_PUBLIC_INPUT && now >= bill.inputOpensAt && now < bill.inputClosesAt;
}

/** Merge Panel and leadership stay neutral: they cannot submit proposals in an official capacity. */
export function canPropose(u: U, bill: Pick<Bill, "stage" | "inputOpensAt" | "inputClosesAt">) {
  return !!u && !isOfficial(u) && inputOpen(bill);
}

export const canMerge = (u: U) => !!u && u.role === "clerk";
export const canViewDashboard = (u: U) => !!u && ["clerk", "speaker", "admin"].includes(u.role);
export const canModerate = (u: U) => !!u && (u.role === "moderator" || u.role === "admin");
export const canAppoint = (u: U) => !!u && (u.role === "speaker" || u.role === "admin");

/** Clerks can draft on any bill; others need an active appointment for this bill. */
export async function canDraft(u: U, billId: string, now = new Date()) {
  if (!u) return false;
  if (u.role === "clerk") return true;
  const a = await db.appointment.findFirst({ where: { userId: u.id, billId, revokedAt: null, expiresAt: { gt: now } } });
  return !!a;
}

export async function draftableBillIds(u: U, now = new Date()): Promise<string[] | "all"> {
  if (!u) return [];
  if (u.role === "clerk") return "all";
  const rows = await db.appointment.findMany({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: now } }, select: { billId: true } });
  return rows.map((r) => r.billId);
}

export function ensure(cond: boolean, message = "You do not have permission to do that."): asserts cond {
  if (!cond) throw new DomainError(message, "forbidden");
}
