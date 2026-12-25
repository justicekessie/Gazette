/**
 * Committee work: sittings (agenda, attendance, quorum, minutes), evidence received (memoranda and
 * public hearings), members' declarations of interest, and the committee's report, built from the
 * record and laid before the House by the Clerk.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { OUTCOME_LABEL } from "../domain";
import { amendmentsScope, canDecideAmendment, ensure, isMP } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { day } from "./sittings";

const clean = (s: string | undefined, max = 300) => normaliseSpace(s ?? "").slice(0, max);
const iso = (d: Date) => d.toISOString().slice(0, 10);

async function inScope(u: User, committee: string) {
  const scope = await amendmentsScope(u);
  ensure(scope === "all" || scope.includes(committee), "Only the committee's chair or the Office of the Clerk can do that.");
}
async function billFor(u: User, slug: string) {
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  ensure(await canDecideAmendment(u, bill), "Only the chair of the committee the bill is referred to, or the Office of the Clerk, can do that.");
  return bill;
}

export async function recordCommitteeSitting(u: User, input: { committee: string; date: string; agenda?: string; attendance?: string[]; quorum?: boolean; minutes?: string }) {
  const committee = clean(input.committee, 150);
  if (!committee) throw new DomainError("Name the committee.");
  await inScope(u, committee);
  const attendance = (input.attendance ?? []).map((a) => clean(a, 120)).filter(Boolean).slice(0, 60);
  const s = await db.committeeSitting.create({ data: { committee, date: day(input.date), agenda: clean(input.agenda, 2000), attendance: JSON.stringify(attendance), quorum: !!input.quorum, minutes: clean(input.minutes, 6000), createdById: u.id } });
  await audit(u.id, "committee.sitting", `committee-sitting:${s.id}`, { label: committee, occurredAt: s.date.toISOString(), count: attendance.length });
  return s;
}

export async function recordHearing(u: User, input: { billSlug: string; kind: string; fromName: string; summary: string; receivedAt: string }) {
  const bill = await billFor(u, input.billSlug);
  if (!["memorandum", "hearing"].includes(input.kind)) throw new DomainError("Choose a memorandum or a hearing.");
  const fromName = clean(input.fromName, 150), summary = clean(input.summary, 2000);
  if (fromName.length < 2 || summary.length < 10) throw new DomainError("Say who it came from and summarise it.");
  const h = await db.hearing.create({ data: { billId: bill.id, kind: input.kind, fromName, summary, receivedAt: day(input.receivedAt), createdById: u.id } });
  await audit(u.id, "hearing.record", `bill:${bill.id}`, { label: `${input.kind === "hearing" ? "Hearing" : "Memorandum"}: ${fromName}`, occurredAt: h.receivedAt.toISOString() });
  return h;
}

/** A member declares an interest in a bill. MPs declare their own; the chair or Clerk can record one for a member. */
export async function declareInterest(u: User, input: { billSlug: string; note: string; name?: string }) {
  const bill = await db.bill.findUnique({ where: { slug: input.billSlug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  const onBehalf = !!input.name && (await canDecideAmendment(u, bill));
  ensure(onBehalf || (await isMP(u)), "Only Members of Parliament declare interests.");
  const note = clean(input.note, 800);
  if (note.length < 10) throw new DomainError("Describe the interest.");
  const name = onBehalf ? clean(input.name, 120) : u.fullName ?? "Member";
  const d = await db.interestDeclaration.create({ data: { billId: bill.id, userId: u.id, name, note } });
  await audit(u.id, "interest.declare", `bill:${bill.id}`, { label: name });
  return d;
}

/** Everything the committee has on a bill: decisions, public input, evidence, declarations, minority views. */
export async function reportRecord(slug: string) {
  const bill = await db.bill.findUnique({ where: { slug }, include: { committeeReport: true } });
  if (!bill) return null;
  const [decisions, proposals, answered, people, themes, hearings, declarations, minority, sittings, refEvent] = await Promise.all([
    db.decision.findMany({ where: { billId: bill.id, targetType: "change_request" }, include: { clause: { select: { num: true, heading: true } } }, orderBy: { createdAt: "asc" } }),
    db.proposal.count({ where: { billId: bill.id, parentId: null, moderation: "visible" } }),
    db.proposal.count({ where: { billId: bill.id, parentId: null, moderation: "visible", status: { not: "under_review" } } }),
    db.clauseVote.groupBy({ by: ["userId"], where: { billId: bill.id, user: { verifiedAt: { not: null } } } }).then((r) => r.length),
    db.theme.findMany({ where: { billId: bill.id, status: "published", count: { gte: 10 } }, orderBy: { count: "desc" }, take: 6, include: { clause: { select: { num: true } } } }),
    db.hearing.findMany({ where: { billId: bill.id }, orderBy: { receivedAt: "asc" } }),
    db.interestDeclaration.findMany({ where: { billId: bill.id }, orderBy: { createdAt: "asc" } }),
    db.minorityStatement.findMany({ where: { billId: bill.id, withdrawnAt: null }, include: { author: { select: { fullName: true } } } }),
    db.committeeSitting.findMany({ where: { committee: bill.committee }, orderBy: { date: "asc" } }),
    db.stageEvent.findFirst({ where: { billId: bill.id, stage: "committee" }, orderBy: { occurredAt: "asc" } }),
  ]);
  const crs = await db.changeRequest.findMany({ where: { code: { in: decisions.map((d) => d.targetRef) } }, select: { code: true, title: true } });
  return {
    bill: { slug: bill.slug, title: bill.title, committee: bill.committee, stage: bill.stage, version: bill.currentVersion, reportDueAt: bill.reportDueAt ? iso(bill.reportDueAt) : null, referredAt: refEvent ? iso(refEvent.occurredAt) : null },
    report: bill.committeeReport ? { body: bill.committeeReport.body, status: bill.committeeReport.status, updatedAt: bill.committeeReport.updatedAt.toISOString(), readyAt: bill.committeeReport.readyAt?.toISOString() ?? null, laidAt: bill.committeeReport.laidAt?.toISOString() ?? null } : null,
    decisions: decisions.map((d) => ({ code: d.targetRef, title: crs.find((c) => c.code === d.targetRef)?.title ?? "", num: d.clause.num, heading: d.clause.heading, outcome: d.outcome, reason: d.reason, sitting: d.sittingDate ? iso(d.sittingDate) : null })),
    input: { proposals, answered, people },
    themes: themes.map((t) => ({ label: t.label, count: t.count, clause: t.clause?.num ?? null })),
    hearings: hearings.map((h) => ({ id: h.id, kind: h.kind, fromName: h.fromName, summary: h.summary, receivedAt: iso(h.receivedAt) })),
    declarations: declarations.map((d) => ({ id: d.id, name: d.name, note: d.note, at: iso(d.createdAt) })),
    minority: minority.map((m) => ({ by: m.author.fullName ?? "A member", joinedBy: m.joinedBy })),
    sittings: sittings.map((s) => ({ id: s.id, date: iso(s.date), agenda: s.agenda, attendance: JSON.parse(s.attendance) as string[], quorum: s.quorum, minutes: s.minutes })),
  };
}
export type ReportRecord = NonNullable<Awaited<ReturnType<typeof reportRecord>>>;

/** A first draft of the report, written from the record. The committee edits it before it is laid. */
export function compileReport(r: ReportRecord): string {
  const adopted = r.decisions.filter((d) => d.outcome !== "not_adopted"), rejected = r.decisions.filter((d) => d.outcome === "not_adopted");
  const L: string[] = [];
  L.push(`# Report of the ${r.bill.committee || "Committee"} on the ${r.bill.title}`);
  L.push(`## 1. Introduction\nThe ${r.bill.title} was referred to the Committee${r.bill.referredAt ? ` on ${r.bill.referredAt}` : ""} for consideration and report.${r.bill.reportDueAt ? ` The report was due on ${r.bill.reportDueAt}.` : ""}`);
  L.push(`## 2. Deliberations\n${r.sittings.length ? `The Committee met ${r.sittings.length} time${r.sittings.length === 1 ? "" : "s"}:\n${r.sittings.map((s) => `- ${s.date}${s.quorum ? "" : " (without a quorum)"}${s.agenda ? `: ${s.agenda}` : ""}`).join("\n")}` : "Record the Committee's sittings on the desk to list them here."}`);
  L.push(`## 3. Public input\n${r.input.people} verified people voted on the bill's clauses, and ${r.input.proposals} citizen proposals were made on Ghazette, of which ${r.input.answered} ${r.input.answered === 1 ? "has" : "have"} a recorded response.${r.themes.length ? `\nThe main concerns raised were:\n${r.themes.map((t) => `- ${t.label} (${t.count} people${t.clause ? `, clause ${t.clause}` : ""})`).join("\n")}` : ""}`);
  L.push(`## 4. Memoranda and hearings\n${r.hearings.length ? r.hearings.map((h) => `- **${h.fromName}** (${h.kind === "hearing" ? "public hearing" : "memorandum"}, ${h.receivedAt}): ${h.summary}`).join("\n") : "No memoranda or hearings are recorded."}`);
  L.push(`## 5. Amendments recommended\n${adopted.length ? adopted.map((d, i) => `${i + 1}. Clause ${d.num} (${d.heading}), ${d.code}: ${d.title}. ${OUTCOME_LABEL[d.outcome]}. ${d.reason}`).join("\n") : "The Committee recommends no amendments."}`);
  if (rejected.length) L.push(`## 6. Proposals not adopted\n${rejected.map((d) => `- Clause ${d.num}, ${d.code}: ${d.title}. ${d.reason}`).join("\n")}`);
  L.push(`## ${rejected.length ? 7 : 6}. Declarations of interest\n${r.declarations.length ? r.declarations.map((d) => `- ${d.name}: ${d.note}`).join("\n") : "No member declared an interest."}`);
  if (r.minority.length) L.push(`## Minority views\n${r.minority.length} minority statement${r.minority.length === 1 ? " is" : "s are"} attached to this report.`);
  L.push(`## Recommendation\nThe Committee recommends to the House the adoption of its report and the passage of the ${r.bill.title}${adopted.length ? ", subject to the amendments above" : ""}.`);
  return L.join("\n\n");
}

export async function saveReport(u: User, slug: string, body: string) {
  const bill = await billFor(u, slug);
  const text = body.replace(/\r/g, "").slice(0, 60000);
  if (text.trim().length < 50) throw new DomainError("The report is too short.");
  const existing = await db.committeeReport.findUnique({ where: { billId: bill.id } });
  if (existing?.status === "laid") throw new DomainError("This report has been laid before the House. It can no longer change.", "conflict");
  await db.committeeReport.upsert({ where: { billId: bill.id }, create: { billId: bill.id, body: text, updatedById: u.id }, update: { body: text, updatedById: u.id, status: "draft", readyAt: null } });
  await audit(u.id, "committee_report.save", `bill:${bill.id}`, { label: bill.title });
}

export async function markReportReady(u: User, slug: string) {
  const bill = await billFor(u, slug);
  const r = await db.committeeReport.findUnique({ where: { billId: bill.id } });
  if (!r) throw new DomainError("Save the report first.");
  if (r.status === "laid") throw new DomainError("This report has already been laid.", "conflict");
  await db.committeeReport.update({ where: { billId: bill.id }, data: { status: "ready", readyAt: new Date() } });
  await audit(u.id, "committee_report.ready", `bill:${bill.id}`, { label: bill.title });
}
