import type { Bill, User } from "@prisma/client";
import { db } from "./db";
import { STAGE_PUBLIC_INPUT } from "./domain";
import { DomainError } from "./errors";

type U = Pick<User, "id" | "role"> | null | undefined;

export function isOfficial(u: U) {
  return !!u && (u.role === "clerk" || u.role === "speaker" || u.role === "moderator" || u.role === "admin");
}

export const VERIFY_FIRST = "Verify your identity first. Only verified people's votes and support are counted.";

/**
 * Identity checked against a Ghana Card. Password registration alone does not do this, so such an account
 * can read, propose and reply, but its votes and support are not accepted or counted.
 */
export const isVerified = (u: Pick<User, "verifiedAt"> | null | undefined) => !!u?.verifiedAt;

type Window = Pick<Bill, "track" | "stage" | "inputOpensAt" | "inputClosesAt"> & { visibility?: string };

/**
 * Public input is open inside the window while a gazetted bill is at the public-input stage, or while
 * a public draft is in consultation (its sponsors opened it to citizens).
 */
export function inputOpen(bill: Window, now = new Date()) {
  const stageOpen = (bill.track === "gazetted" && bill.stage === STAGE_PUBLIC_INPUT)
    || (bill.track === "draft" && bill.stage === "consultation" && bill.visibility === "public");
  return stageOpen && !!bill.inputOpensAt && !!bill.inputClosesAt && now >= bill.inputOpensAt && now < bill.inputClosesAt;
}

/** The Clerk, the Speaker and moderators stay neutral: they cannot submit proposals in an official capacity. */
export function canPropose(u: U, bill: Window) {
  return !!u && !isOfficial(u) && inputOpen(bill);
}

export const canMerge = (u: U) => !!u && u.role === "clerk";
export const canViewDashboard = (u: U) => !!u && ["clerk", "speaker", "leader", "admin"].includes(u.role);
/** The full audit log (every recorded action, including moderation and account events). */
export const canViewAuditLog = (u: U) => !!u && ["admin", "clerk", "speaker"].includes(u.role);
export const canModerate = (u: U) => !!u && (u.role === "moderator" || u.role === "admin");
export const canAppoint = (u: U) => !!u && (u.role === "speaker" || u.role === "admin");

/**
 * Gazetted bills (Track B): clerks can propose amendments on any bill; others need an active
 * appointment. Drafts (Track A) are not handled here yet: their workspace arrives in a later phase.
 */
export async function canDraft(u: U, billId: string, now = new Date()) {
  if (!u) return false;
  const bill = await db.bill.findUnique({ where: { id: billId }, select: { track: true } });
  if (!bill || bill.track !== "gazetted") return false;
  if (u.role === "clerk") return true;
  const a = await db.appointment.findFirst({ where: { userId: u.id, billId, revokedAt: null, expiresAt: { gt: now } } });
  return !!a;
}

export async function draftableBillIds(u: U, now = new Date()): Promise<string[] | "all"> {
  if (!u) return [];
  if (u.role === "clerk") return "all";
  const rows = await db.appointment.findMany({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: now }, bill: { track: "gazetted" } }, select: { billId: true } });
  return rows.map((r) => r.billId);
}

type Affiliated = Pick<User, "id"> | null | undefined;

/** Active, verified affiliations of one kind. */
async function affiliations(u: Affiliated, kind: string) {
  if (!u) return [];
  return db.affiliation.findMany({ where: { userId: u.id, kind, verifiedAt: { not: null }, revokedAt: null } });
}

/** A verified, current Member of Parliament. */
export async function isMP(u: Affiliated) {
  return (await affiliations(u, "mp")).length > 0;
}

/** Holds a verified office, e.g. "majority_leader". */
export async function holdsOffice(u: Affiliated, office: string) {
  return (await affiliations(u, "office")).some((a) => a.detail === office);
}

/** Only verified MPs can start a Track A draft; they become its lead sponsor. */
export const canStartDraft = isMP;

/** Anyone signed in can file a bill idea for an MP to adopt, except neutral officials. */
export const canFileBillIdea = (u: U) => !!u && !["clerk", "speaker", "moderator"].includes(u.role);

/** Only verified MPs can adopt a bill idea, which starts a draft. */
export const canAdoptBillIdea = isMP;

/** Who sees a bill at all. Gazetted bills are public; drafts follow their visibility setting. */
export async function canSeeBill(u: Affiliated, bill: Pick<Bill, "id" | "track" | "visibility">) {
  if (bill.track === "gazetted" || bill.visibility === "public") return true;
  if (!u) return false;
  const sponsor = await db.sponsorship.findFirst({ where: { billId: bill.id, userId: u.id, withdrawnAt: null, declinedAt: null } });
  if (sponsor) return true;
  if (bill.visibility === "invited")
    return !!(await db.billMember.findFirst({ where: { billId: bill.id, userId: u.id, acceptedAt: { not: null }, revokedAt: null } }));
  return false;
}

/** Committees whose chair this person is (verified office "committee_chair", committee in extra). */
export async function committeesChaired(u: Affiliated) {
  return (await affiliations(u, "office")).filter((a) => a.detail === "committee_chair" && a.extra).map((a) => a.extra!);
}

/**
 * Committee Amendments Desk. The committee chair decides amendments to bills before their committee;
 * the Clerk records a decision on the committee's behalf, with the sitting at which it was taken.
 */
export async function amendmentsScope(u: (Affiliated & { role: string }) | null | undefined): Promise<"all" | string[]> {
  if (!u) return [];
  if (u.role === "clerk" || u.role === "admin") return "all";
  return committeesChaired(u);
}
export async function canUseAmendmentsDesk(u: (Affiliated & { role: string }) | null | undefined) {
  const s = await amendmentsScope(u);
  return s === "all" || s.length > 0;
}
export async function canDecideAmendment(u: (Affiliated & { role: string }) | null | undefined, bill: Pick<Bill, "committee">) {
  const s = await amendmentsScope(u);
  return s === "all" || (!!bill.committee && s.includes(bill.committee));
}

/** The caucus a House leader leads: from their office, else from their own MP seat. */
export async function leaderCaucus(u: Affiliated): Promise<string | null> {
  const offices = await affiliations(u, "office");
  if (offices.some((a) => a.detail === "majority_leader")) return "majority";
  if (offices.some((a) => a.detail === "minority_leader")) return "minority";
  return null;
}
/** House business: leaders plan the Order Paper; the Speaker and Clerk see it too. */
export async function canPlanBusiness(u: (Affiliated & { role: string }) | null | undefined) {
  if (!u) return false;
  if (["leader", "speaker", "clerk", "admin"].includes(u.role)) return true;
  return !!(await leaderCaucus(u));
}

/** The Speaker approves gazettement and refers bills; the Clerk records notices and stage steps. */
export const canDecideGazettement = (u: U) => !!u && (u.role === "speaker" || u.role === "admin");
export const canRecordHouseSteps = (u: U) => !!u && (u.role === "clerk" || u.role === "admin");
/** The Clerk verifies MPs and offices. */
export const canVerifyAffiliations = (u: U) => !!u && (u.role === "clerk" || u.role === "admin");

export function ensure(cond: boolean, message = "You do not have permission to do that."): asserts cond {
  if (!cond) throw new DomainError(message, "forbidden");
}

/**
 * Who checks and publishes plain-language summaries of a bill: the Clerk's Office (and admins) on any
 * bill, and the bill's own sponsors who are on the platform and have accepted.
 */
export async function canEditSummaries(u: Affiliated & { role?: string } | null | undefined, billId: string) {
  if (!u) return false;
  if (u.role === "clerk" || u.role === "admin") return true;
  return !!(await db.sponsorship.findFirst({ where: { billId, userId: u.id, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null } }));
}
