/**
 * The Chair: rulings kept as precedent, committee report deadlines and requests for more time,
 * and admission of notices of motions, questions and statements.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canDecideAmendment, canDecideGazettement, ensure, isMP } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { notify } from "./notifications";
import { day } from "./sittings";

const clean = (s: string | undefined, max = 300) => normaliseSpace(s ?? "").slice(0, max);
const chairOnly = (u: User) => ensure(canDecideGazettement(u), "Only the Speaker or a Deputy Speaker can do that.");
export const NOTICE_KINDS = ["motion", "question", "statement"] as const;

/* ---------- rulings ---------- */
export async function recordRuling(u: User, input: { date: string; title: string; body: string; billSlug?: string; tags?: string }) {
  chairOnly(u);
  const title = clean(input.title, 200), body = (input.body ?? "").replace(/\r/g, "").trim().slice(0, 30000);
  if (title.length < 5 || body.length < 30) throw new DomainError("Give the ruling a title and its full text.");
  const bill = input.billSlug ? await db.bill.findUnique({ where: { slug: input.billSlug } }) : null;
  const r = await db.ruling.create({ data: { date: day(input.date), title, body, billId: bill?.id ?? null, tags: clean(input.tags, 200), byId: u.id, byName: u.fullName ?? "The Speaker" } });
  await audit(u.id, "ruling.record", bill ? `bill:${bill.id}` : `ruling:${r.id}`, { label: title, occurredAt: r.date.toISOString() });
  return r;
}
export async function rulings(q = "") {
  const term = q.trim();
  const rows = await db.ruling.findMany({
    where: term ? { OR: [{ title: { contains: term, mode: "insensitive" } }, { body: { contains: term, mode: "insensitive" } }, { tags: { contains: term, mode: "insensitive" } }] } : {},
    orderBy: { date: "desc" }, take: 200, include: { bill: { select: { slug: true, title: true } } },
  });
  return rows.map((r) => ({ id: r.id, date: r.date.toISOString().slice(0, 10), title: r.title, body: r.body, tags: r.tags.split(",").map((t) => t.trim()).filter(Boolean), by: r.byName, bill: r.bill }));
}

/* ---------- report deadlines ---------- */
export async function setReportDeadline(u: User, slug: string, date: string) {
  chairOnly(u);
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  const due = day(date);
  if (due.getTime() < Date.now() - 86_400_000) throw new DomainError("The deadline cannot be in the past.");
  await db.bill.update({ where: { id: bill.id }, data: { reportDueAt: due } });
  await audit(u.id, "referral.deadline", `bill:${bill.id}`, { occurredAt: due.toISOString() });
}
export async function requestExtension(u: User, slug: string, input: { newDueAt: string; reason: string }) {
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  ensure(await canDecideAmendment(u, bill), "Only the committee's chair or the Office of the Clerk can ask for more time.");
  const newDueAt = day(input.newDueAt), reason = clean(input.reason, 1000);
  if (bill.reportDueAt && newDueAt <= bill.reportDueAt) throw new DomainError("Ask for a date after the current deadline.");
  if (reason.length < 15) throw new DomainError("Explain why the committee needs more time.");
  if (await db.extensionRequest.findFirst({ where: { billId: bill.id, status: "pending" } })) throw new DomainError("A request for more time is already waiting for the Speaker.", "conflict");
  const r = await db.extensionRequest.create({ data: { billId: bill.id, requestedById: u.id, newDueAt, reason } });
  const chairs = await db.user.findMany({ where: { role: "speaker", deletedAt: null }, select: { id: true } });
  await notify(db, chairs.map((c) => c.id), { type: "appointment", link: "/speaker", title: `More time asked for the ${bill.title}`, body: `The committee asks to report by ${newDueAt.toISOString().slice(0, 10)}.` });
  return r;
}
export async function decideExtension(u: User, id: string, grant: boolean, note?: string) {
  chairOnly(u);
  const r = await db.extensionRequest.findUnique({ where: { id }, include: { bill: true } });
  if (!r) throw new DomainError("Request not found.", "not_found");
  if (r.status !== "pending") throw new DomainError("This request has already been decided.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.extensionRequest.update({ where: { id }, data: { status: grant ? "granted" : "refused", decidedById: u.id, decidedAt: new Date(), decisionNote: clean(note, 1000) || null } });
    if (grant) await tx.bill.update({ where: { id: r.billId }, data: { reportDueAt: r.newDueAt } });
    await notify(tx, [r.requestedById], { type: "appointment", link: "/merge/committee", title: grant ? "More time granted" : "More time refused", body: `${r.bill.title}: ${grant ? `report now due ${r.newDueAt.toISOString().slice(0, 10)}` : "the deadline stands"}.${note ? ` ${clean(note, 300)}` : ""}` });
    await audit(u.id, "referral.extension", `bill:${r.billId}`, { outcome: grant ? "granted" : "refused", occurredAt: r.newDueAt.toISOString() }, tx);
  });
}

/* ---------- notices of business ---------- */
export async function giveNotice(u: User, input: { kind: string; title: string; text: string; billSlug?: string }) {
  ensure(await isMP(u), "Only Members of Parliament give notice of business.");
  if (!NOTICE_KINDS.includes(input.kind as (typeof NOTICE_KINDS)[number])) throw new DomainError("Choose a motion, a question or a statement.");
  const title = clean(input.title, 200), text = clean(input.text, 4000);
  if (title.length < 5 || text.length < 20) throw new DomainError("Give a title and the full text of the notice.");
  const bill = input.billSlug ? await db.bill.findUnique({ where: { slug: input.billSlug } }) : null;
  const n = await db.businessNotice.create({ data: { kind: input.kind, title, text, byId: u.id, byName: u.fullName ?? "A Member", billId: bill?.id ?? null } });
  await audit(u.id, "notice.give", `notice:${n.id}`, { label: title });
  return n;
}
export async function decideNotice(u: User, id: string, admit: boolean, reason?: string) {
  chairOnly(u);
  const n = await db.businessNotice.findUnique({ where: { id } });
  if (!n) throw new DomainError("Notice not found.", "not_found");
  if (n.status !== "pending") throw new DomainError("This notice has already been decided.", "conflict");
  const why = clean(reason, 1000);
  if (!admit && why.length < 10) throw new DomainError("Give the Member a reason for not admitting the notice.");
  await db.businessNotice.update({ where: { id }, data: { status: admit ? "admitted" : "declined", reason: why || null, decidedById: u.id, decidedAt: new Date() } });
  await notify(db, [n.byId], { type: "appointment", link: "/drafts", title: admit ? `Your ${n.kind} was admitted` : `Your ${n.kind} was not admitted`, body: `${n.title}${why ? `: ${why}` : ""}` });
  await audit(u.id, "notice.decide", n.billId ? `bill:${n.billId}` : `notice:${n.id}`, { label: n.title, outcome: admit ? "admitted" : "declined" });
}
export async function notices(filter: { status?: string; byId?: string } = {}) {
  const rows = await db.businessNotice.findMany({ where: { ...(filter.status ? { status: filter.status } : {}), ...(filter.byId ? { byId: filter.byId } : {}) }, orderBy: { createdAt: "desc" }, take: 100, include: { bill: { select: { slug: true, title: true } } } });
  return rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, text: n.text, by: n.byName, status: n.status, reason: n.reason, bill: n.bill, createdAt: n.createdAt.toISOString() }));
}
