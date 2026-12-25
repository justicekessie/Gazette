/**
 * Sittings of the House, run by the Office of the Clerk: the calendar, each sitting's Order Paper,
 * its Votes and Proceedings, papers laid, and what happens to a bill after it passes.
 *
 * Recording a bill item as taken in the Votes and Proceedings records that step on the bill itself
 * (through recordStage, with all its checks), so the Clerk records a sitting once and every bill it
 * touched moves.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { HOUSE_STAGES, stageIndex, stageLabel } from "../domain";
import { canRecordHouseSteps, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { recordStage } from "./clerk";
import { followersOf, notify } from "./notifications";

import { ITEM_KINDS, OUTCOMES, PAPER_KINDS, SITTING_STATUS, type ItemKind } from "../sittings-shared";
export { ITEM_KINDS, ITEM_KIND_LABEL, OUTCOMES, OUTCOME_TEXT, PAPER_KINDS, PAPER_KIND_LABEL, SITTING_STATUS } from "../sittings-shared";

const clean = (s: string | undefined, max = 300) => normaliseSpace(s ?? "").slice(0, max);
/** A calendar day at midnight UTC. Throws on a bad date. */
export function day(s: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw new DomainError("Give the date as YYYY-MM-DD.");
  const d = new Date(s.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) throw new DomainError("That is not a valid date.");
  return d;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const clerkOnly = (u: User) => ensure(canRecordHouseSteps(u), "Only the Office of the Clerk can do that.");

/* ---------- the calendar ---------- */

export async function createSitting(clerk: User, input: { date: string; meeting?: string; note?: string }) {
  clerkOnly(clerk);
  const date = day(input.date);
  if (await db.sitting.findUnique({ where: { date } })) throw new DomainError("There is already a sitting on that day.", "conflict");
  const s = await db.sitting.create({ data: { date, meeting: clean(input.meeting, 120), note: clean(input.note, 500) || null, createdById: clerk.id } });
  // Every Order Paper opens with prayers and the Speaker's communications.
  await db.orderPaperItem.createMany({ data: [
    { sittingId: s.id, order: 1, kind: "prayers", title: "Prayers" },
    { sittingId: s.id, order: 2, kind: "announcements", title: "Communication from the Speaker" },
  ] });
  await audit(clerk.id, "sitting.create", `sitting:${s.id}`, { occurredAt: date.toISOString() });
  return s;
}

export async function updateSitting(clerk: User, id: string, input: { status?: string; meeting?: string; note?: string; hansardUrl?: string }) {
  clerkOnly(clerk);
  const s = await db.sitting.findUnique({ where: { id } });
  if (!s) throw new DomainError("Sitting not found.", "not_found");
  if (input.status && !SITTING_STATUS.includes(input.status as (typeof SITTING_STATUS)[number])) throw new DomainError("Choose a status.");
  const hansard = input.hansardUrl === undefined ? undefined : clean(input.hansardUrl, 500);
  if (hansard && !/^https:\/\//.test(hansard)) throw new DomainError("The Hansard link must start with https://");
  await db.sitting.update({ where: { id }, data: {
    ...(input.status ? { status: input.status } : {}),
    ...(input.meeting !== undefined ? { meeting: clean(input.meeting, 120) } : {}),
    ...(input.note !== undefined ? { note: clean(input.note, 500) || null } : {}),
    ...(hansard !== undefined ? { hansardUrl: hansard || null } : {}),
  } });
  await audit(clerk.id, "sitting.update", `sitting:${id}`, { status: input.status ?? s.status });
}

/* ---------- the Order Paper ---------- */

export async function addItem(clerk: User, sittingId: string, input: { kind: string; title?: string; detail?: string; billSlug?: string; stage?: string }) {
  clerkOnly(clerk);
  const s = await db.sitting.findUnique({ where: { id: sittingId }, include: { items: { select: { order: true } } } });
  if (!s) throw new DomainError("Sitting not found.", "not_found");
  if (!ITEM_KINDS.includes(input.kind as ItemKind)) throw new DomainError("Choose the kind of business.");
  let billId: string | null = null, stage: string | null = null, title = clean(input.title, 300);
  if (input.kind === "bill") {
    const bill = input.billSlug ? await db.bill.findUnique({ where: { slug: input.billSlug } }) : null;
    if (!bill || bill.track !== "gazetted") throw new DomainError("Choose a gazetted bill.");
    const to = stageIndex(input.stage ?? "");
    if (to < 0) throw new DomainError("Choose the stage the bill takes at this sitting.");
    if (to <= stageIndex(bill.stage)) throw new DomainError(`The ${bill.title} is already at ${stageLabel(bill.stage)}.`);
    billId = bill.id; stage = HOUSE_STAGES[to].key;
    title ||= `${stageLabel(stage)}: ${bill.title}`;
  }
  if (title.length < 3) throw new DomainError("Give the item a title.");
  const order = Math.max(0, ...s.items.map((i) => i.order)) + 1;
  const item = await db.orderPaperItem.create({ data: { sittingId, order, kind: input.kind, title, detail: clean(input.detail, 1000), billId, stage } });
  await audit(clerk.id, "order_paper.item", `sitting:${sittingId}`, { label: title, ...(stage ? { to: stage } : {}) });
  return item;
}

export async function moveItem(clerk: User, itemId: string, dir: -1 | 1) {
  clerkOnly(clerk);
  const item = await db.orderPaperItem.findUnique({ where: { id: itemId } });
  if (!item) throw new DomainError("Item not found.", "not_found");
  const all = await db.orderPaperItem.findMany({ where: { sittingId: item.sittingId }, orderBy: { order: "asc" } });
  const i = all.findIndex((x) => x.id === itemId), j = i + dir;
  if (j < 0 || j >= all.length) return;
  await db.$transaction([
    db.orderPaperItem.update({ where: { id: all[i].id }, data: { order: all[j].order } }),
    db.orderPaperItem.update({ where: { id: all[j].id }, data: { order: all[i].order } }),
  ]);
}

export async function removeItem(clerk: User, itemId: string) {
  clerkOnly(clerk);
  const item = await db.orderPaperItem.findUnique({ where: { id: itemId } });
  if (!item) throw new DomainError("Item not found.", "not_found");
  if (item.outcome !== "pending") throw new DomainError("This item already has a recorded outcome. Record it as withdrawn instead.", "conflict");
  await db.orderPaperItem.delete({ where: { id: itemId } });
  await audit(clerk.id, "order_paper.remove", `sitting:${item.sittingId}`, { label: item.title });
}

export async function publishOrderPaper(clerk: User, sittingId: string) {
  clerkOnly(clerk);
  const s = await db.sitting.findUnique({ where: { id: sittingId }, include: { items: { include: { bill: true } } } });
  if (!s) throw new DomainError("Sitting not found.", "not_found");
  if (s.items.length < 3) throw new DomainError("Add the day's business before publishing the Order Paper.");
  await db.sitting.update({ where: { id: sittingId }, data: { orderPaperPublishedAt: new Date() } });
  // Tell followers of each bill on the Order Paper.
  for (const it of s.items.filter((x) => x.bill)) {
    const followers = await followersOf(db, it.bill!.id);
    await notify(db, followers, { type: "stage", link: `/sittings/${iso(s.date)}`, title: `${it.bill!.title} is on the Order Paper`, body: `${stageLabel(it.stage ?? "")} is listed for the sitting on ${iso(s.date)}.` });
  }
  await audit(clerk.id, "order_paper.publish", `sitting:${sittingId}`, { occurredAt: s.date.toISOString(), count: s.items.length });
}

/* ---------- Votes and Proceedings ---------- */

export async function recordOutcome(clerk: User, itemId: string, input: { outcome: string; note?: string }) {
  clerkOnly(clerk);
  const item = await db.orderPaperItem.findUnique({ where: { id: itemId }, include: { sitting: true, bill: true } });
  if (!item) throw new DomainError("Item not found.", "not_found");
  if (!OUTCOMES.includes(input.outcome as (typeof OUTCOMES)[number]) || input.outcome === "pending") throw new DomainError("Choose what happened.");
  if (item.sitting.votesPublishedAt) throw new DomainError("The Votes and Proceedings for this sitting are published. They can no longer change.", "conflict");
  if (item.sitting.date.getTime() > Date.now()) throw new DomainError("Record what happened once the sitting has taken place.");
  if (item.outcome === "taken" && item.billId) throw new DomainError("This bill's step is already recorded on the bill.", "conflict");
  // A bill taken at this sitting moves to its new stage, with the sitting as the record.
  if (input.outcome === "taken" && item.bill && item.stage)
    await recordStage(clerk, { billSlug: item.bill.slug, stage: item.stage, occurredAt: iso(item.sitting.date), reference: `Votes and Proceedings, ${iso(item.sitting.date)}`, note: clean(input.note, 500) });
  await db.orderPaperItem.update({ where: { id: itemId }, data: { outcome: input.outcome, outcomeNote: clean(input.note, 500) || null } });
  if (item.sitting.status === "scheduled") await db.sitting.update({ where: { id: item.sittingId }, data: { status: "held" } });
  await audit(clerk.id, "votes.record", `sitting:${item.sittingId}`, { label: item.title, outcome: input.outcome });
}

export async function publishVotes(clerk: User, sittingId: string) {
  clerkOnly(clerk);
  const s = await db.sitting.findUnique({ where: { id: sittingId }, include: { items: true } });
  if (!s) throw new DomainError("Sitting not found.", "not_found");
  const pending = s.items.filter((i) => i.outcome === "pending" && i.kind !== "prayers" && i.kind !== "announcements");
  if (pending.length) throw new DomainError(`Record what happened to every item first (${pending.length} left).`);
  await db.sitting.update({ where: { id: sittingId }, data: { votesPublishedAt: new Date(), status: s.status === "scheduled" ? "held" : s.status } });
  await audit(clerk.id, "votes.publish", `sitting:${sittingId}`, { occurredAt: s.date.toISOString() });
}

/* ---------- papers laid ---------- */

export async function layPaper(clerk: User, input: { sittingId?: string; billSlug?: string; kind: string; title: string; laidBy: string; laidAt: string }) {
  clerkOnly(clerk);
  if (!PAPER_KINDS.includes(input.kind as (typeof PAPER_KINDS)[number])) throw new DomainError("Choose the kind of paper.");
  const title = clean(input.title), laidBy = clean(input.laidBy, 150);
  if (title.length < 3 || laidBy.length < 3) throw new DomainError("Give the paper's title and who laid it.");
  const laidAt = day(input.laidAt);
  const bill = input.billSlug ? await db.bill.findUnique({ where: { slug: input.billSlug } }) : null;
  if (input.billSlug && !bill) throw new DomainError("Bill not found.", "not_found");
  // Laying the committee's report moves the bill to "Report laid".
  if (input.kind === "committee_report" && bill && stageIndex(bill.stage) < stageIndex("report_laid"))
    await recordStage(clerk, { billSlug: bill.slug, stage: "report_laid", occurredAt: iso(laidAt), reference: `Report laid by ${laidBy}` });
  const p = await db.paperLaid.create({ data: { sittingId: input.sittingId || null, billId: bill?.id ?? null, kind: input.kind, title, laidBy, laidAt } });
  if (input.kind === "committee_report" && bill) await db.committeeReport.updateMany({ where: { billId: bill.id }, data: { status: "laid", laidAt } });
  await audit(clerk.id, "paper.lay", bill ? `bill:${bill.id}` : `paper:${p.id}`, { label: title, occurredAt: laidAt.toISOString() });
  return p;
}

/* ---------- after passage ---------- */

export async function authenticateBill(clerk: User, slug: string) {
  clerkOnly(clerk);
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  if (bill.stage !== "passed") throw new DomainError("Only a passed bill can be authenticated for assent.");
  if (bill.authenticatedAt) throw new DomainError("This bill is already authenticated.", "conflict");
  await db.bill.update({ where: { id: bill.id }, data: { authenticatedAt: new Date(), authenticatedById: clerk.id } });
  await audit(clerk.id, "bill.authenticate", `bill:${bill.id}`, { version: bill.currentVersion });
}

export async function recordAssent(clerk: User, slug: string, input: { assentedAt: string; actNumber: string }) {
  clerkOnly(clerk);
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  if (!bill.authenticatedAt) throw new DomainError("Authenticate the passed text before recording assent.");
  const act = clean(input.actNumber, 60);
  if (!/\d/.test(act)) throw new DomainError("Give the Act's number, e.g. Act 1120.");
  const at = day(input.assentedAt);
  if (bill.stage === "passed") await recordStage(clerk, { billSlug: slug, stage: "assent", occurredAt: iso(at), reference: act });
  await db.bill.update({ where: { id: bill.id }, data: { assentedAt: at, actNumber: act } });
  await audit(clerk.id, "bill.assent", `bill:${bill.id}`, { label: act, occurredAt: at.toISOString() });
}

/* ---------- reading ---------- */

export async function sittingsList(opts: { publicOnly?: boolean } = {}) {
  const rows = await db.sitting.findMany({
    where: opts.publicOnly ? { orderPaperPublishedAt: { not: null } } : {},
    orderBy: { date: "desc" }, take: 120,
    include: { items: { include: { bill: { select: { slug: true, title: true, stage: true } } }, orderBy: { order: "asc" } }, papers: { include: { bill: { select: { slug: true, title: true } } } } },
  });
  return rows.map((s) => ({
    id: s.id, date: iso(s.date), status: s.status, meeting: s.meeting, note: s.note, hansardUrl: s.hansardUrl,
    orderPaperPublishedAt: s.orderPaperPublishedAt?.toISOString() ?? null, votesPublishedAt: s.votesPublishedAt?.toISOString() ?? null,
    items: s.items.map((i) => ({ id: i.id, order: i.order, kind: i.kind, title: i.title, detail: i.detail, stage: i.stage, outcome: i.outcome, outcomeNote: i.outcomeNote, bill: i.bill })),
    papers: s.papers.map((p) => ({ id: p.id, kind: p.kind, title: p.title, laidBy: p.laidBy, laidAt: iso(p.laidAt), bill: p.bill })),
  }));
}
export type SittingRow = Awaited<ReturnType<typeof sittingsList>>[number];

/** The committee's adopted amendments to a bill, in clause order, for the Consideration Stage. */
export async function marshalledList(slug: string) {
  const bill = await db.bill.findUnique({ where: { slug }, include: { clauses: { select: { id: true, num: true, heading: true } } } });
  if (!bill) return null;
  const decisions = await db.decision.findMany({ where: { billId: bill.id, targetType: "change_request", outcome: { in: ["adopted", "adopted_with_edits"] } }, orderBy: { createdAt: "asc" } });
  const versions = await db.billVersion.findMany({ where: { billId: bill.id, source: { in: decisions.map((d) => d.targetRef) } } });
  const crs = await db.changeRequest.findMany({ where: { code: { in: decisions.map((d) => d.targetRef) } }, select: { code: true, title: true, oldText: true, newText: true } });
  const items = decisions.map((d) => {
    const c = bill.clauses.find((x) => x.id === d.clauseId);
    const v = versions.find((x) => x.source === d.targetRef), cr = crs.find((x) => x.code === d.targetRef);
    return { code: d.targetRef, num: c?.num ?? 0, heading: c?.heading ?? "", outcome: d.outcome, reason: d.reason, title: cr?.title ?? "", oldText: v?.oldText ?? cr?.oldText ?? "", newText: v?.newText ?? cr?.newText ?? "", sitting: d.sittingDate ? iso(d.sittingDate) : null };
  }).sort((a, b) => a.num - b.num);
  return { slug: bill.slug, title: bill.title, committee: bill.committee, stage: bill.stage, version: bill.currentVersion, items };
}
