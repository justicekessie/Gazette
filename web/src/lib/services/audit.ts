import { createHash } from "node:crypto";
import type { AuditEvent } from "@prisma/client";
import { db, type Tx } from "../db";

/**
 * Tamper-evident audit log.
 *
 * Every event gets the next sequence number and a SHA-256 hash over its own fields plus the previous
 * event's hash. The database refuses UPDATE and DELETE on the table (see the migration
 * 20261213030000_data_protection_audit_chain), and anyone can recompute the chain with
 * verifyAuditChain(), so a change made around the app (directly in the database) shows up as a break.
 * The current head hash is shown publicly on /record so outsiders can keep their own copy of it.
 *
 * Writers take a transaction-scoped advisory lock, so events are chained one at a time, in commit order.
 */
const AUDIT_LOCK = 7_011_771_105; // arbitrary constant: "audit" chain lock

/** Must match the SQL in the migration that chained the events written before this log was hashed. */
export function auditPayload(e: { seq: number; prevHash: string | null; actorId: string | null; action: string; target: string; data: string; billId: string | null; createdAt: Date }): string {
  const fields = [String(e.seq), e.prevHash, e.actorId, e.action, e.target, e.data, e.billId, e.createdAt.toISOString()];
  return fields.map((f) => (f === null ? "-;" : `${Buffer.byteLength(f, "utf8")}:${f};`)).join("");
}

export function auditHash(e: Parameters<typeof auditPayload>[0]): string {
  return createHash("sha256").update(auditPayload(e), "utf8").digest("hex");
}

/** Work out which bill an event concerns, from its target or data, so the public record can list it. */
async function billFor(tx: Tx, target: string, data: Record<string, unknown>): Promise<string | null> {
  if (typeof data.billId === "string") return data.billId;
  const [kind, ref] = [target.slice(0, target.indexOf(":")), target.slice(target.indexOf(":") + 1)];
  if (kind === "bill") {
    const b = await tx.bill.findFirst({ where: { OR: [{ id: ref }, { slug: ref }] }, select: { id: true } });
    if (b) return b.id;
  }
  if (kind === "cr") return (await tx.changeRequest.findUnique({ where: { code: ref }, select: { billId: true } }))?.billId ?? null;
  if (kind === "proposal") return (await tx.proposal.findUnique({ where: { id: ref }, select: { billId: true } }))?.billId ?? null;
  if (typeof data.bill === "string") return (await tx.bill.findUnique({ where: { slug: data.bill }, select: { id: true } }))?.id ?? null;
  return null;
}

async function append(tx: Tx, actorId: string | null, action: string, target: string, data: Record<string, unknown>) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_LOCK}::bigint)`;
  const last = await tx.auditEvent.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, hash: true } });
  const row = {
    seq: (last?.seq ?? 0) + 1,
    prevHash: last?.hash ?? null,
    actorId,
    action,
    target,
    data: JSON.stringify(data),
    billId: await billFor(tx, target, data),
    createdAt: new Date(),
  };
  return tx.auditEvent.create({ data: { ...row, hash: auditHash(row) } });
}

/**
 * Record an action. Pass the surrounding transaction when there is one, so the event commits (or rolls
 * back) with the change it describes.
 */
export async function audit(actorId: string | null, action: string, target: string, data: Record<string, unknown> = {}, tx: Tx = db) {
  if (tx === db) return db.$transaction((t) => append(t, actorId, action, target, data));
  return append(tx, actorId, action, target, data);
}

export type ChainCheck = { valid: boolean; count: number; head: string | null; brokenAt?: number; reason?: string };

/** Recompute the whole chain. Reads in pages, so it works on long logs. */
export async function verifyAuditChain(tx: Tx = db): Promise<ChainCheck> {
  let prev: string | null = null;
  let expected = 1;
  for (;;) {
    const rows: AuditEvent[] = await tx.auditEvent.findMany({ where: { seq: { gte: expected } }, orderBy: { seq: "asc" }, take: 1000 });
    if (!rows.length) break;
    for (const r of rows) {
      if (r.seq !== expected) return { valid: false, count: expected - 1, head: prev, brokenAt: expected, reason: `Event ${expected} is missing.` };
      if (r.prevHash !== prev) return { valid: false, count: expected - 1, head: prev, brokenAt: r.seq, reason: `Event ${r.seq} does not point at the event before it.` };
      if (auditHash(r) !== r.hash) return { valid: false, count: expected - 1, head: prev, brokenAt: r.seq, reason: `Event ${r.seq} was changed after it was recorded.` };
      prev = r.hash;
      expected++;
    }
  }
  return { valid: true, count: expected - 1, head: prev };
}

/* ---------- reading the log ---------- */

/** Official actions on a bill's House record, which anyone can see (for bills the public can see). */
export const PUBLIC_ACTIONS = [
  "bill.intake", "bill.stage", "bill.input_window", "bill.import_version", "bill.import_draft",
  "change_request.decide", "proposal.respond", "summary.approve", "summary.unpublish",
  "gazette.notice", "gazettement.request", "gazettement.decide", "gazettement.return", "gazettement.withdraw",
  "gazettement.check", "gazettement.advice", "bill.urgency", "bill.referral",
  "minority_statement.file", "minority_statement.withdraw", "idea.adopt",
  "votes.review", "votes.review_cleared", "theme.publish", "theme.unpublish",
  "paper.lay", "bill.authenticate", "bill.assent", "committee_report.ready", "hearing.record", "interest.declare",
  "ruling.record", "referral.extension", "notice.decide",
] as const;

/** Data fields safe to show on the public record. Anything else (user ids, file names) stays internal. */
const PUBLIC_FIELDS = ["as", "sitting", "from", "to", "occurredAt", "reference", "notice", "version", "label", "outcome", "opens", "closes", "clauses", "changed", "added", "removed", "status", "clause", "count"];

export const ACTION_LABEL: Record<string, string> = {
  "law.import": "Law imported for review", "law.publish": "Law published in the library", "law.correct": "Law text corrected against the official print",
  "maintenance.on": "Maintenance mode turned on", "maintenance.off": "Maintenance mode turned off", "rules.publish": "Moderation rules: new edition",
  "role.request": "Role change requested", "role.approve": "Role change approved", "role.reject": "Role change rejected",
  "data_request.open": "Data protection request received", "data_request.close": "Data protection request closed", "ops.record": "Operations log entry",
  "bill.sensitive_on": "Sensitive mode turned on", "bill.sensitive_off": "Sensitive mode turned off",
  "sitting.create": "Sitting added to the calendar",
  "sitting.update": "Sitting updated",
  "order_paper.item": "Item added to an Order Paper",
  "order_paper.remove": "Item removed from an Order Paper",
  "order_paper.publish": "Order Paper published",
  "votes.record": "Votes and Proceedings entry recorded",
  "votes.publish": "Votes and Proceedings published",
  "paper.lay": "Paper laid before the House",
  "bill.authenticate": "Passed text authenticated for assent",
  "bill.assent": "Assent and Act number recorded",
  "committee.sitting": "Committee sitting recorded",
  "committee_report.save": "Committee report draft saved",
  "committee_report.ready": "Committee report ready to lay",
  "hearing.record": "Evidence to the committee recorded",
  "interest.declare": "Interest declared",
  "ruling.record": "Ruling from the Chair recorded",
  "referral.deadline": "Committee report deadline set",
  "referral.extension": "Decision on more time to report",
  "notice.give": "Notice of business given",
  "notice.decide": "Speaker's decision on a notice",
  "business.save": "Business statement draft saved",
  "business.agree": "Business statement agreed",
  "business.publish": "Business statement published",
  "whip.notice": "Whip notice issued",
  "moderation.quality": "Moderation decision checked",
  "moderation.sensitive": "Stricter screening switched on or off",
  "takedown.record": "Takedown request recorded",
  "takedown.decide": "Takedown request decided",
  "admin.role_request": "Role change requested",
  "admin.role_decide": "Role change decided",
  "admin.data_request": "Data-protection request closed",
  "admin.setting": "Setting changed",
  "admin.opslog": "Operations log entry",
  "chain.anchor": "Daily fingerprint of the audit log published",
  "minority_statement.file": "Minority statement filed",
  "minority_statement.withdraw": "Minority statement withdrawn",
  "idea.adopt": "Bill idea adopted as a draft",
  "bill.intake": "Gazetted bill entered",
  "bill.stage": "Stage recorded",
  "bill.input_window": "Public input window set",
  "bill.import_version": "New version saved",
  "bill.import_draft": "Draft started",
  "change_request.decide": "Change request decided",
  "change_request.open": "Change request opened",
  "proposal.respond": "Response to a public proposal",
  "proposal.create": "Proposal submitted",
  "proposal.reply": "Reply posted",
  "votes.review": "Clause voting results marked as under review",
  "votes.review_cleared": "Review of clause voting results closed",
  "account.region": "Region changed",
  "proposal.report": "Proposal reported",
  "proposal.resubmit": "Proposal resubmitted",
  "gazette.notice": "Gazette notice recorded",
  "gazettement.request": "Gazettement requested",
  "gazettement.decide": "Speaker's decision on gazettement",
  "gazettement.check": "Clerk checked the gazettement pack",
  "gazettement.advice": "Committee on Private Members' Bills advice recorded",
  "gazettement.return": "Gazettement Request returned",
  "gazettement.withdraw": "Gazettement Request withdrawn",
  "bill.urgency": "Urgency certified or withdrawn",
  "bill.referral": "Referred to committee",
  "draft.sign_off": "Sponsor signed off the final text",
  "affiliation.verify": "Affiliation verified",
  "affiliation.revoke": "Affiliation revoked",
  "appointment.create": "Drafting rights granted",
  "appointment.revoke": "Drafting rights revoked",
  "moderation.publish": "Moderator published a proposal",
  "moderation.return": "Moderator returned a proposal",
  "moderation.remove": "Moderator removed a proposal",
  "moderation.bulk": "Bulk moderation",
  "moderation.escalate": "Escalated to an admin",
  "moderation.appeal": "Removal appealed",
  "moderation.appeal_upheld": "Appeal decided: removal upheld",
  "moderation.appeal_overturned": "Appeal decided: proposal restored",
  "user.verified": "Account verified",
  "account.consent": "Privacy notice accepted",
  "account.profile_visibility": "Profile visibility changed",
  "account.export": "Personal data exported",
  "account.delete": "Account deleted",
  "account.2fa.enabled": "Two-factor sign-in turned on",
  "account.2fa.disabled": "Two-factor sign-in turned off",
  "account.2fa.recovery_regenerated": "New two-factor recovery codes made",
  "account.2fa.recovery_used": "Two-factor recovery code used",
  "account.2fa.replaced": "Two-factor sign-in moved to a new phone",
  "account.2fa.reset": "Two-factor sign-in reset by an official",
  "bill.follow": "Bill followed",
  "summary.ai_draft": "Plain-language summaries drafted by AI",
  "summary.edit": "Plain-language summary edited",
  "summary.approve": "Plain-language summary approved",
  "summary.unpublish": "Plain-language summary taken down for review",
  "theme.group": "Public input grouped into draft themes",
  "theme.edit": "Theme renamed or rewritten",
  "theme.publish": "Themes in public input published",
  "theme.unpublish": "Theme taken down for review",
  "theme.hide": "Theme hidden",
};

/** Actions taken in an official capacity: what the admin log's "Official actions" filter shows. */
export const OFFICIAL_PREFIXES = ["bill.", "change_request.decide", "proposal.respond", "gazette", "affiliation.", "appointment.", "moderation.publish", "moderation.return", "moderation.remove", "moderation.bulk", "moderation.escalate", "moderation.appeal_", "votes.review", "summary.", "account.2fa.reset", "theme."];
export const isOfficialAction = (a: string) => a !== "bill.follow" && OFFICIAL_PREFIXES.some((p) => a.startsWith(p));

export function publicData(raw: string): Record<string, unknown> {
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(d).filter(([k]) => PUBLIC_FIELDS.includes(k)));
  } catch {
    return {};
  }
}

const actorSelect = { select: { id: true, displayMode: true, fullName: true, region: true, title: true, organisation: true, role: true, deletedAt: true } } as const;

/** The public record: official actions on bills the public can see, newest first. */
export async function publicRecord(opts: { billSlug?: string; before?: number; take?: number } = {}) {
  const take = Math.min(opts.take ?? 50, 200);
  const rows = await db.auditEvent.findMany({
    where: {
      action: { in: [...PUBLIC_ACTIONS] },
      billId: { not: null },
      ...(opts.before ? { seq: { lt: opts.before } } : {}),
    },
    orderBy: { seq: "desc" },
    take: take * 3,
    include: { actor: actorSelect },
  });
  const billIds = [...new Set(rows.map((r) => r.billId!))];
  const bills = await db.bill.findMany({ where: { id: { in: billIds } }, select: { id: true, slug: true, title: true, track: true, visibility: true } });
  const byId = new Map(bills.map((b) => [b.id, b]));
  return rows
    .map((r) => ({ ...r, billRow: byId.get(r.billId!) }))
    .filter((r) => r.billRow && (r.billRow.track === "gazetted" || r.billRow.visibility === "public") && (!opts.billSlug || r.billRow.slug === opts.billSlug))
    .slice(0, take);
}

/** The full log, for admins and the Clerk and Speaker. */
export async function adminLog(opts: { official?: boolean; action?: string; before?: number; take?: number } = {}) {
  const take = Math.min(opts.take ?? 100, 500);
  const where = {
    ...(opts.action ? { action: opts.action } : {}),
    ...(opts.before ? { seq: { lt: opts.before } } : {}),
  };
  const rows = await db.auditEvent.findMany({ where, orderBy: { seq: "desc" }, take: opts.official ? take * 4 : take, include: { actor: actorSelect } });
  return (opts.official ? rows.filter((r) => isOfficialAction(r.action)) : rows).slice(0, take);
}

export async function chainHead() {
  return db.auditEvent.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, hash: true, createdAt: true } });
}
