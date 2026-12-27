/**
 * Checks on the people who run Ghazette: moderation quality sampling, sensitive mode for a bill,
 * takedown requests from authorities, two-person role changes, data protection requests,
 * daily anchors of the audit chain and the operations log.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canModerate, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit, verifyAuditChain } from "./audit";
import { notify } from "./notifications";

const DAY = 86_400_000;
const clean = (s: string | undefined, max = 1000) => normaliseSpace(s ?? "").slice(0, max);
const adminOnly = (u: User) => ensure(u.role === "admin", "Only an administrator can do that.");

/* ---------- moderation quality ---------- */
/** Up to n recent decisions by other moderators that this moderator has not yet reviewed. */
export async function qualitySample(mod: User, n = 8) {
  ensure(canModerate(mod), "Only moderators can review decisions.");
  const done = await db.qualityReview.findMany({ where: { reviewerId: mod.id }, select: { proposalId: true } });
  const rows = await db.proposal.findMany({
    where: { moderatedAt: { gte: new Date(Date.now() - 14 * DAY) }, moderatedById: { not: mod.id }, moderation: { in: ["visible", "removed", "returned"] }, id: { notIn: done.map((d) => d.proposalId) } },
    select: { id: true, text: true, reason: true, moderation: true, moderationCategory: true, moderationReason: true, moderatedAt: true, moderatedBy: { select: { fullName: true } }, bill: { select: { title: true } }, clause: { select: { num: true } } },
    take: 200,
  });
  // A fair sample, not the most recent: shuffle, then take n.
  for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  return rows.slice(0, n);
}
export async function reviewDecision(mod: User, proposalId: string, agree: boolean, note?: string) {
  ensure(canModerate(mod), "Only moderators can review decisions.");
  const p = await db.proposal.findUnique({ where: { id: proposalId } });
  if (!p?.moderatedById) throw new DomainError("Decision not found.", "not_found");
  if (p.moderatedById === mod.id) throw new DomainError("Review someone else’s decisions, not your own.");
  if (!agree && clean(note).length < 5) throw new DomainError("Say what you would have decided instead.");
  await db.qualityReview.upsert({ where: { proposalId_reviewerId: { proposalId, reviewerId: mod.id } }, create: { proposalId, reviewerId: mod.id, agree, note: clean(note) || null }, update: { agree, note: clean(note) || null } });
}
/** How often reviewers agreed with each moderator's decisions over the last 90 days. */
export async function qualityByModerator() {
  const reviews = await db.qualityReview.findMany({ where: { createdAt: { gte: new Date(Date.now() - 90 * DAY) } }, select: { agree: true, proposalId: true } });
  if (!reviews.length) return [];
  const props = await db.proposal.findMany({ where: { id: { in: reviews.map((r) => r.proposalId) } }, select: { id: true, moderatedBy: { select: { id: true, fullName: true } } } });
  const who = new Map(props.map((p) => [p.id, p.moderatedBy]));
  const by = new Map<string, { name: string; reviewed: number; agreed: number }>();
  for (const r of reviews) {
    const m = who.get(r.proposalId); if (!m) continue;
    const e = by.get(m.id) ?? { name: m.fullName ?? "Moderator", reviewed: 0, agreed: 0 };
    e.reviewed++; if (r.agree) e.agreed++;
    by.set(m.id, e);
  }
  return [...by.values()].sort((a, b) => b.reviewed - a.reviewed);
}

/** Exposure to harmful material today, for a gentle prompt to take a break. */
export async function exposureToday(mod: User) {
  const since = new Date(Date.now() - DAY);
  const [decided, harmful] = await Promise.all([
    db.proposal.count({ where: { moderatedById: mod.id, moderatedAt: { gte: since } } }),
    db.proposal.count({ where: { moderatedById: mod.id, moderatedAt: { gte: since }, moderationCategory: { in: ["abuse", "personal_info"] } } }),
  ]);
  return { decided, harmful, nudge: harmful >= 15 || decided >= 120 };
}

export async function setLanguages(u: User, langs: string[]) {
  ensure(canModerate(u), "Only moderators list their languages here.");
  const list = [...new Set(langs.map((l) => clean(l, 30)).filter(Boolean))].slice(0, 8);
  await db.user.update({ where: { id: u.id }, data: { languages: list.join(", ") } });
}

/* ---------- sensitive mode ---------- */
export async function setSensitiveMode(u: User, slug: string, on: boolean, reason: string) {
  ensure(canModerate(u), "Only moderators can do that.");
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  const why = clean(reason, 500);
  if (on && why.length < 10) throw new DomainError("Say why every proposal on this bill should be checked first.");
  await db.bill.update({ where: { id: bill.id }, data: { sensitiveMode: on, sensitiveReason: on ? why : null } });
  await audit(u.id, on ? "bill.sensitive_on" : "bill.sensitive_off", `bill:${bill.id}`, { reason: why || undefined });
}

/* ---------- takedown requests ---------- */
export async function recordTakedown(u: User, input: { authority: string; reference: string; target: string; receivedAt: string }) {
  ensure(canModerate(u), "Only moderators and administrators record takedown requests.");
  const authority = clean(input.authority, 200), reference = clean(input.reference, 200), target = clean(input.target, 500);
  if (authority.length < 3 || target.length < 3) throw new DomainError("Say who sent the request and what it asks to remove.");
  const receivedAt = new Date(`${input.receivedAt}T00:00:00Z`);
  if (Number.isNaN(receivedAt.getTime())) throw new DomainError("Give the date the request was received.");
  const t = await db.takedownRequest.create({ data: { authority, reference, target, receivedAt, createdById: u.id } });
  await audit(u.id, "takedown.record", `takedown:${t.id}`, { label: authority });
  return t;
}
export async function decideTakedown(u: User, id: string, status: "complied" | "partly" | "refused", reason: string) {
  adminOnly(u);
  const t = await db.takedownRequest.findUnique({ where: { id } });
  if (!t) throw new DomainError("Request not found.", "not_found");
  if (t.status !== "pending") throw new DomainError("This request has already been decided.", "conflict");
  const why = clean(reason);
  if (why.length < 10) throw new DomainError("Record the reason for the decision. It is counted in the transparency report.");
  await db.takedownRequest.update({ where: { id }, data: { status, decisionReason: why, decidedById: u.id, decidedAt: new Date() } });
  await audit(u.id, "takedown.decide", `takedown:${id}`, { outcome: status });
}
export async function takedownCounts(from: Date, to: Date) {
  const rows = await db.takedownRequest.groupBy({ by: ["status"], where: { receivedAt: { gte: from, lt: to } }, _count: { _all: true } });
  const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
  return { received: rows.reduce((a, r) => a + r._count._all, 0), complied: n("complied"), partly: n("partly"), refused: n("refused"), pending: n("pending") };
}

/* ---------- two-person role changes ---------- */
export const ROLES = ["citizen", "clerk", "speaker", "leader", "moderator", "admin"] as const;
/** Accounts matching a name, for choosing whose role to change. */
export async function findAccounts(admin: User, name: string) {
  adminOnly(admin);
  const q = clean(name, 80);
  if (q.length < 3) return [];
  return db.user.findMany({ where: { deletedAt: null, fullName: { contains: q, mode: "insensitive" } }, select: { id: true, fullName: true, role: true, region: true }, take: 10 });
}
export async function requestRoleChange(admin: User, input: { userId: string; role: string; reason: string }) {
  adminOnly(admin);
  if (!ROLES.includes(input.role as (typeof ROLES)[number])) throw new DomainError("Choose a role.");
  const user = await db.user.findFirst({ where: { id: input.userId, deletedAt: null } });
  if (!user) throw new DomainError("Account not found.", "not_found");
  if (user.role === input.role) throw new DomainError("The account already has that role.");
  const reason = clean(input.reason, 500);
  if (reason.length < 10) throw new DomainError("Say why the role should change.");
  if (await db.roleChangeRequest.findFirst({ where: { userId: user.id, status: "pending" } })) throw new DomainError("A change for this account is already waiting for approval.", "conflict");
  const r = await db.roleChangeRequest.create({ data: { userId: user.id, userName: user.fullName ?? "Unnamed account", fromRole: user.role, role: input.role, reason, requestedById: admin.id } });
  const others = await db.user.findMany({ where: { role: "admin", deletedAt: null, id: { not: admin.id } }, select: { id: true } });
  await notify(db, others.map((o) => o.id), { type: "appointment", link: "/admin", title: "A role change needs your approval", body: `${r.userName}: ${user.role} to ${input.role}.` });
  await audit(admin.id, "role.request", `user:${user.id}`, { label: `${user.role} → ${input.role}` });
  return r;
}
export async function decideRoleChange(admin: User, id: string, approve: boolean) {
  adminOnly(admin);
  const r = await db.roleChangeRequest.findUnique({ where: { id } });
  if (!r) throw new DomainError("Request not found.", "not_found");
  if (r.status !== "pending") throw new DomainError("This request has already been decided.", "conflict");
  if (r.requestedById === admin.id) throw new DomainError("A second administrator must approve a role change you asked for.", "forbidden");
  await db.$transaction(async (tx) => {
    await tx.roleChangeRequest.update({ where: { id }, data: { status: approve ? "approved" : "rejected", decidedById: admin.id, decidedAt: new Date() } });
    if (approve) {
      await tx.user.update({ where: { id: r.userId }, data: { role: r.role } });
      // A changed role takes effect on the next sign-in: end the account's sessions.
      await tx.session.deleteMany({ where: { userId: r.userId } });
    }
    await audit(admin.id, approve ? "role.approve" : "role.reject", `user:${r.userId}`, { label: `${r.fromRole} → ${r.role}` }, tx);
  });
}

/* ---------- data protection requests ---------- */
export const DATA_KINDS = ["access", "correct", "delete", "object", "other"] as const;
export const DATA_KIND_LABEL: Record<string, string> = { access: "A copy of my data", correct: "Correct my data", delete: "Delete my data", object: "Stop a use of my data", other: "Something else" };
/** Target for answering a request, counted from the day it arrives. */
export const DATA_REQUEST_DAYS = 30;
export async function submitDataRequest(user: User | null, input: { kind: string; detail: string; contact?: string }) {
  if (!DATA_KINDS.includes(input.kind as (typeof DATA_KINDS)[number])) throw new DomainError("Choose what you are asking for.");
  const detail = clean(input.detail, 3000), contact = clean(input.contact, 200);
  if (detail.length < 10) throw new DomainError("Tell us a little more so we can act on it.");
  if (!user && contact.length < 5) throw new DomainError("Give an email address or phone number so we can reply.");
  const r = await db.dataRequest.create({ data: { userId: user?.id ?? null, contact, kind: input.kind, detail, dueAt: new Date(Date.now() + DATA_REQUEST_DAYS * DAY) } });
  await audit(user?.id ?? null, "data_request.open", `data_request:${r.id}`, { label: input.kind });
  return r;
}
export async function closeDataRequest(admin: User, id: string, status: "done" | "refused", response: string) {
  adminOnly(admin);
  const r = await db.dataRequest.findUnique({ where: { id } });
  if (!r) throw new DomainError("Request not found.", "not_found");
  if (r.status !== "open") throw new DomainError("This request is already closed.", "conflict");
  const text = clean(response, 3000);
  if (text.length < 10) throw new DomainError("Write the reply the person will receive.");
  await db.dataRequest.update({ where: { id }, data: { status, response: text, closedById: admin.id, closedAt: new Date() } });
  if (r.userId) await notify(db, [r.userId], { type: "verification", link: "/account", title: status === "done" ? "Your data request is complete" : "Your data request was refused", body: text.slice(0, 280) });
  await audit(admin.id, "data_request.close", `data_request:${id}`, { outcome: status });
}

/* ---------- daily anchors of the audit chain ---------- */
/** Record the chain head once a day. Published anchors let anyone check that earlier history was not rewritten. */
export async function anchorChain(now = new Date()) {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const existing = await db.chainAnchor.findUnique({ where: { day: dayStart } });
  if (existing) return { created: false, anchor: existing };
  const chain = await verifyAuditChain();
  if (!chain.valid || !chain.head) return { created: false, anchor: null, broken: !chain.valid };
  const anchor = await db.chainAnchor.create({ data: { day: dayStart, seq: chain.count, hash: chain.head } });
  return { created: true, anchor };
}
/** Check each anchor still matches the event at its sequence number. */
export async function anchors(limit = 14) {
  const rows = await db.chainAnchor.findMany({ orderBy: { day: "desc" }, take: limit });
  const events = await db.auditEvent.findMany({ where: { seq: { in: rows.map((r) => r.seq) } }, select: { seq: true, hash: true } });
  return rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), seq: r.seq, hash: r.hash, holds: events.find((e) => e.seq === r.seq)?.hash === r.hash }));
}

/* ---------- operations log ---------- */
export const OPS_KINDS = ["backup_drill", "restore_drill", "incident"] as const;
export const OPS_LABEL: Record<string, string> = { backup_drill: "Backup check", restore_drill: "Restore drill", incident: "Incident" };
export async function recordOps(admin: User, input: { kind: string; title: string; body: string; at: string }) {
  adminOnly(admin);
  if (!OPS_KINDS.includes(input.kind as (typeof OPS_KINDS)[number])) throw new DomainError("Choose the kind of entry.");
  const title = clean(input.title, 200), body = (input.body ?? "").trim().slice(0, 10000);
  if (title.length < 5 || body.length < 10) throw new DomainError("Give a title and what happened.");
  const at = new Date(input.at);
  if (Number.isNaN(at.getTime())) throw new DomainError("Give the date.");
  await db.opsLog.create({ data: { kind: input.kind, title, body, at, byId: admin.id, byName: admin.fullName ?? "Administrator" } });
  await audit(admin.id, "ops.record", "ops", { label: title });
}

/* ---------- alerts for the administrator ---------- */
export async function adminAlerts() {
  const now = new Date();
  const [chain, roleReqs, dataOverdue, dataOpen, takedowns, stale, failedEmail, m, lastDrill] = await Promise.all([
    verifyAuditChain(),
    db.roleChangeRequest.count({ where: { status: "pending" } }),
    db.dataRequest.count({ where: { status: "open", dueAt: { lt: now } } }),
    db.dataRequest.count({ where: { status: "open" } }),
    db.takedownRequest.count({ where: { status: "pending" } }),
    db.proposal.count({ where: { escalatedAt: { lt: new Date(now.getTime() - 2 * DAY) }, moderation: { in: ["held", "visible"] } } }),
    db.emailOutbox.count({ where: { status: "failed", createdAt: { gte: new Date(now.getTime() - DAY) } } }),
    db.setting.findUnique({ where: { key: "maintenance" } }),
    db.opsLog.findFirst({ where: { kind: { in: ["backup_drill", "restore_drill"] } }, orderBy: { at: "desc" } }),
  ]);
  const out: { tone: "red" | "gold"; text: string }[] = [];
  if (!chain.valid) out.push({ tone: "red", text: `The audit chain is broken at event ${chain.brokenAt}. ${chain.reason}` });
  if (dataOverdue) out.push({ tone: "red", text: `${dataOverdue} data protection ${dataOverdue === 1 ? "request is" : "requests are"} past the ${DATA_REQUEST_DAYS}-day target.` });
  if (stale) out.push({ tone: "gold", text: `${stale} escalated ${stale === 1 ? "item has" : "items have"} waited more than two days.` });
  if (roleReqs) out.push({ tone: "gold", text: `${roleReqs} role ${roleReqs === 1 ? "change waits" : "changes wait"} for a second administrator.` });
  if (takedowns) out.push({ tone: "gold", text: `${takedowns} takedown ${takedowns === 1 ? "request waits" : "requests wait"} for a decision.` });
  if (dataOpen && !dataOverdue) out.push({ tone: "gold", text: `${dataOpen} data protection ${dataOpen === 1 ? "request is" : "requests are"} open.` });
  if (failedEmail) out.push({ tone: "gold", text: `${failedEmail} ${failedEmail === 1 ? "email" : "emails"} failed to send in the last day.` });
  if (m && (JSON.parse(m.value) as { on: boolean }).on) out.push({ tone: "gold", text: "Maintenance mode is on: new proposals and votes are paused." });
  if (!lastDrill || lastDrill.at < new Date(now.getTime() - 90 * DAY)) out.push({ tone: "gold", text: "No backup or restore drill recorded in the last 90 days." });
  return out;
}
