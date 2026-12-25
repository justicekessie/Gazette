import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { BILL_TYPES, CAUCUSES, GAZETTE_NOTICE_DAYS, HOUSE_STAGES, OFFICES, stageIndex, stageLabel, type HouseStage } from "../domain";
import { canRecordHouseSteps, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { windowProblem, ymd } from "../input-window";
import { followersOf, notify } from "./notifications";
import { recordVersion } from "./versions";
import { queueBillAlert, stageAlertText } from "./phone";

const DAY = 86_400_000;

/** Dates here are calendar days. Ghana keeps UTC, so "after today" means a later UTC date. */
const isAfterToday = (d: Date) => d.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10);

export interface IntakeClause { part: string; heading: string; text: string }
export interface IntakeInput {
  title: string;
  summary: string;
  billType: string;
  sponsor: string;
  committee: string;
  tags?: string;
  noticeNumber: string;
  /** ISO date the Gazette was published. */
  publishedAt: string;
  documentUrl?: string;
  /** ISO dates of the public input window. Optional: without them the bill opens no input. */
  inputOpensAt?: string;
  inputClosesAt?: string;
  clauses: IntakeClause[];
}

function date(s: string | undefined, label: string): Date | null {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new DomainError(`${label} is not a valid date.`);
  return d;
}

function required(s: string | undefined, label: string, min = 3, max = 300) {
  const v = normaliseSpace(s ?? "");
  if (v.length < min) throw new DomainError(`${label} is required.`);
  return v.slice(0, max);
}

export function slugFor(title: string) {
  return title.toLowerCase().replace(/\b(bill|act)\b,?\s*\d{4}$/, "").replace(/\(|\)/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "bill";
}

/**
 * The Clerk brings a bill gazetted outside the platform (every government bill) into Track B.
 * The text saved here is version 1.0, "As gazetted", and is never changed afterwards.
 */
export async function intakeGazettedBill(clerk: User, input: IntakeInput) {
  ensure(canRecordHouseSteps(clerk), "Only the Clerk can bring a gazetted bill onto the platform.");
  const title = required(input.title, "The bill's title", 5, 200);
  const summary = required(input.summary, "A short summary", 10, 600);
  const sponsor = required(input.sponsor, "The sponsor", 3, 150);
  const committee = normaliseSpace(input.committee ?? "").slice(0, 150);
  if (!BILL_TYPES.includes(input.billType as (typeof BILL_TYPES)[number])) throw new DomainError("Choose whether this is a government or a private member's bill.");
  const noticeNumber = required(input.noticeNumber, "The Gazette notice number", 1, 100);
  const publishedAt = date(input.publishedAt, "The Gazette date");
  if (!publishedAt) throw new DomainError("The Gazette date is required.");
  if (isAfterToday(publishedAt)) throw new DomainError("The Gazette date cannot be in the future. Record the bill once the Gazette is published.");
  const documentUrl = normaliseSpace(input.documentUrl ?? "") || null;
  if (documentUrl && !/^https:\/\//.test(documentUrl)) throw new DomainError("The document link must start with https://.");
  const opens = date(input.inputOpensAt, "The input window's start");
  const closes = date(input.inputClosesAt, "The input window's end");
  if (!!opens !== !!closes) throw new DomainError("Give both dates of the public input window, or neither.");
  if (opens && closes) {
    // An earlier bill can be recorded with the window it had, so past dates are allowed here.
    const problem = windowProblem(ymd(opens), ymd(closes), { gazettedAt: ymd(publishedAt) });
    if (problem) throw new DomainError(problem.replace("The window", "The public input window"));
  }

  const clauses = input.clauses
    .map((c) => ({ part: normaliseSpace(c.part) || "Part I", heading: normaliseSpace(c.heading), text: normaliseSpace(c.text) }))
    .filter((c) => c.heading || c.text);
  if (!clauses.length) throw new DomainError("Add the bill's clauses before saving.");
  const bad = clauses.findIndex((c) => !c.heading || c.text.length < 5);
  if (bad >= 0) throw new DomainError(`Clause ${bad + 1} needs a heading and its text.`);

  let slug = slugFor(title);
  if (await db.bill.findUnique({ where: { slug } })) slug = `${slug}-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 6)}`;

  const now = new Date();
  const openNow = !!opens && !!closes && opens <= now && now < closes;
  return db.$transaction(async (tx) => {
    const bill = await tx.bill.create({
      data: {
        slug, title, summary, sponsor, committee, tags: normaliseSpace(input.tags ?? "").slice(0, 200),
        track: "gazetted", billType: input.billType, visibility: "public",
        stage: openNow ? "public_input" : "gazetted",
        gazettedAt: publishedAt, inputOpensAt: opens, inputClosesAt: closes,
        clauses: { create: clauses.map((c, i) => ({ key: `s${i + 1}`, num: i + 1, part: c.part, heading: c.heading, text: c.text, gazettedText: c.text, order: i })) },
      },
    });
    await recordVersion(tx, bill, "1.0", "gazette");
    await tx.gazetteNotice.create({ data: { billId: bill.id, number: noticeNumber, publishedAt, documentUrl, recordedById: clerk.id } });
    await tx.sponsorship.create({ data: { billId: bill.id, name: sponsor, role: "lead", acceptedAt: publishedAt } });
    await tx.stageEvent.create({ data: { billId: bill.id, stage: "gazetted", occurredAt: publishedAt, reference: noticeNumber, recordedById: clerk.id } });
    if (openNow) await tx.stageEvent.create({ data: { billId: bill.id, stage: "public_input", occurredAt: opens!, recordedById: clerk.id } });
    await audit(clerk.id, "bill.intake", `bill:${bill.id}`, { slug, notice: noticeNumber, clauses: clauses.length }, tx);
    return bill;
  });
}

export interface StageInput { billSlug: string; stage: string; occurredAt: string; reference?: string; note?: string; committee?: string }

/** Earliest date first reading can take place: 14 days after the Gazette (Article 106(2)(b)), unless urgent. */
export function earliestFirstReading(gazettedAt: Date, urgent: boolean) {
  return urgent ? gazettedAt : new Date(gazettedAt.getTime() + GAZETTE_NOTICE_DAYS * DAY);
}

/** The Clerk records the next step in the House, with its date and Votes and Proceedings reference. */
export async function recordStage(clerk: User, input: StageInput) {
  ensure(canRecordHouseSteps(clerk), "Only the Clerk can record steps in the House.");
  const bill = await db.bill.findUnique({ where: { slug: input.billSlug } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  const to = stageIndex(input.stage);
  if (to < 0) throw new DomainError("Choose a stage.");
  const from = stageIndex(bill.stage);
  if (to <= from) throw new DomainError(`This bill is already at ${stageLabel(bill.stage)}. Stages only move forward.`, "conflict");
  const stage = HOUSE_STAGES[to].key as HouseStage;
  const occurredAt = date(input.occurredAt, "The date");
  if (!occurredAt) throw new DomainError("Give the date of this step.");
  if (isAfterToday(occurredAt)) throw new DomainError("Record a step once it has happened, not in advance.");
  if (bill.gazettedAt && occurredAt < bill.gazettedAt) throw new DomainError("A step cannot be dated before the bill was gazetted.");
  // Only House steps count: a bill that began as a draft also has its drafting history on record.
  const houseOnly = { billId: bill.id, stage: { in: HOUSE_STAGES.map((s) => s.key as string) } };
  const last = await db.stageEvent.findFirst({ where: houseOnly, orderBy: { occurredAt: "desc" } });
  if (last && occurredAt < last.occurredAt) throw new DomainError(`This date is before the last recorded step (${stageLabel(last.stage)}).`);

  const reachesFirstReading = from < stageIndex("first_reading") && to >= stageIndex("first_reading");
  if (reachesFirstReading && bill.gazettedAt) {
    const earliest = earliestFirstReading(bill.gazettedAt, bill.urgent);
    if (occurredAt < earliest)
      throw new DomainError(`First reading must be at least ${GAZETTE_NOTICE_DAYS} days after the Gazette (on or after ${earliest.toISOString().slice(0, 10)}), unless the Speaker certifies the bill as urgent.`);
  }
  if (stage === "public_input" && (!bill.inputOpensAt || !bill.inputClosesAt))
    throw new DomainError("Set the public input window before opening public input.");

  const reference = normaliseSpace(input.reference ?? "").slice(0, 200) || null;
  const note = normaliseSpace(input.note ?? "").slice(0, 500) || null;
  const committee = normaliseSpace(input.committee ?? "").slice(0, 150);
  if (stage === "committee" && !committee && !bill.committee) throw new DomainError("Name the committee the bill is referred to.");

  return db.$transaction(async (tx) => {
    // Move the bill only if no one else recorded a step since it was read above, so two
    // concurrent requests cannot both pass validation and leave the stages out of order.
    const moved = await tx.bill.updateMany({
      where: { id: bill.id, stage: bill.stage },
      data: {
        stage,
        ...(reachesFirstReading ? { firstReadingAt: occurredAt } : {}),
        ...(committee ? { committee } : {}),
      },
    });
    if (moved.count !== 1) throw new DomainError("Another step was recorded for this bill just now. Reload and try again.", "conflict");
    const latest = await tx.stageEvent.findFirst({ where: houseOnly, orderBy: { occurredAt: "desc" } });
    if (latest && occurredAt < latest.occurredAt) throw new DomainError(`This date is before the last recorded step (${stageLabel(latest.stage)}).`);
    await tx.stageEvent.create({ data: { billId: bill.id, stage, occurredAt, reference, note, recordedById: clerk.id } });
    const followers = await followersOf(tx, bill.id);
    await notify(tx, followers, { type: "bill_updated", link: `/bills/${bill.slug}`, title: `${bill.title}: ${stageLabel(stage)}`, body: `The Clerk recorded ${stageLabel(stage).toLowerCase()} on ${occurredAt.toISOString().slice(0, 10)}.${reference ? ` ${reference}.` : ""}` });
    await queueBillAlert(tx, bill.id, stageAlertText(bill, stage, occurredAt));
    await audit(clerk.id, "bill.stage", `bill:${bill.id}`, { from: bill.stage, to: stage, occurredAt: occurredAt.toISOString(), reference }, tx);
    return { stage };
  });
}

/** The Clerk sets or moves a gazetted bill's public input window. */
export async function setInputWindow(clerk: User, billSlug: string, opensAt: string, closesAt: string) {
  ensure(canRecordHouseSteps(clerk), "Only the Clerk can set the public input window.");
  const bill = await db.bill.findUnique({ where: { slug: billSlug } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  const opens = date(opensAt, "The window's start"), closes = date(closesAt, "The window's end");
  if (!opens || !closes) throw new DomainError("Give both dates of the window.");
  if (bill.stage !== "gazetted" && bill.stage !== "public_input") throw new DomainError("Public input has ended for this bill: it is already before the House.");
  const problem = windowProblem(ymd(opens), ymd(closes), {
    gazettedAt: bill.gazettedAt ? ymd(bill.gazettedAt) : null, firstReadingAt: bill.firstReadingAt ? ymd(bill.firstReadingAt) : null,
    urgent: bill.urgent, currentOpens: bill.inputOpensAt ? ymd(bill.inputOpensAt) : null, today: ymd(new Date()),
  });
  if (problem) throw new DomainError(problem);
  await db.bill.update({ where: { id: bill.id }, data: { inputOpensAt: opens, inputClosesAt: closes } });
  await audit(clerk.id, "bill.input_window", `bill:${bill.id}`, { opens: opens.toISOString(), closes: closes.toISOString() });
}

/* ---------- verification of MPs and offices ---------- */

export interface AffiliationInput { userId: string; kind: "mp" | "office" | "cso" | "expert"; detail: string; extra?: string }

const LEADER_OFFICES = ["majority_leader", "minority_leader"];
/** The Deputy Speakers preside in the Speaker's absence, so their office carries the Speaker's desk. */
const CHAIR_OFFICES = ["first_deputy_speaker", "second_deputy_speaker"];

/**
 * The Clerk verifies MPs and offices; an admin verifies CSOs and experts.
 * Granting a Leader's office gives the account the leader role.
 */
export async function verifyAffiliation(by: User, input: AffiliationInput) {
  const official = input.kind === "mp" || input.kind === "office";
  ensure(official ? canRecordHouseSteps(by) : by.role === "admin", official ? "Only the Clerk can verify MPs and offices." : "Only an administrator can verify CSOs and experts.");
  const user = await db.user.findUnique({ where: { id: input.userId } });
  if (!user) throw new DomainError("Person not found.", "not_found");
  const detail = normaliseSpace(input.detail ?? "").slice(0, 150);
  if (input.kind === "office") {
    if (!OFFICES.includes(detail as (typeof OFFICES)[number])) throw new DomainError("Choose an office.");
  } else if (detail.length < 2) throw new DomainError(input.kind === "mp" ? "Enter the constituency." : "Enter the organisation or field.");
  let extra = normaliseSpace(input.extra ?? "").slice(0, 150) || null;
  if (input.kind === "mp" && !CAUCUSES.includes(extra as (typeof CAUCUSES)[number])) throw new DomainError("Choose the MP's caucus.");
  if (input.kind === "office" && detail === "committee_chair" && !extra) throw new DomainError("Name the committee.");
  if (input.kind === "office" && detail !== "committee_chair") extra = null;
  if (input.kind === "office" && (detail === "speaker" || detail === "clerk")) throw new DomainError("The Speaker's and Clerk's offices are set by an administrator.");

  const existing = await db.affiliation.findFirst({ where: { userId: user.id, kind: input.kind, detail, revokedAt: null } });
  if (existing?.verifiedAt) throw new DomainError("This person already holds that verified capacity.", "conflict");
  const now = new Date();
  return db.$transaction(async (tx) => {
    const a = existing
      ? await tx.affiliation.update({ where: { id: existing.id }, data: { extra, verifiedById: by.id, verifiedAt: now } })
      : await tx.affiliation.create({ data: { userId: user.id, kind: input.kind, detail, extra, verifiedById: by.id, verifiedAt: now } });
    if (input.kind === "office" && LEADER_OFFICES.includes(detail) && user.role === "citizen")
      await tx.user.update({ where: { id: user.id }, data: { role: "leader" } });
    if (input.kind === "office" && CHAIR_OFFICES.includes(detail) && ["citizen", "leader"].includes(user.role))
      await tx.user.update({ where: { id: user.id }, data: { role: "speaker" } });
    await notify(tx, [user.id], { type: "verification", link: "/", title: "Your account has been verified", body: input.kind === "mp" ? `Verified as the MP for ${detail}.` : input.kind === "office" ? `Verified in the office of ${detail.replace(/_/g, " ")}.` : `Verified: ${detail}.` });
    await audit(by.id, "affiliation.verify", `affiliation:${a.id}`, { user: user.id, kind: input.kind, detail }, tx);
    return a;
  });
}

export async function revokeAffiliation(by: User, affiliationId: string, reason: string) {
  const a = await db.affiliation.findUnique({ where: { id: affiliationId }, include: { user: true } });
  if (!a || a.revokedAt) throw new DomainError("Not found.", "not_found");
  const official = a.kind === "mp" || a.kind === "office";
  ensure(official ? canRecordHouseSteps(by) : by.role === "admin", "You cannot change this verification.");
  const r = normaliseSpace(reason);
  if (r.length < 5) throw new DomainError("Give a reason, for the record.");
  await db.$transaction(async (tx) => {
    await tx.affiliation.update({ where: { id: a.id }, data: { revokedAt: new Date() } });
    if (a.kind === "office" && CHAIR_OFFICES.includes(a.detail) && a.user.role === "speaker") {
      const other = await tx.affiliation.findFirst({ where: { userId: a.userId, kind: "office", detail: { in: CHAIR_OFFICES }, revokedAt: null, id: { not: a.id } } });
      if (!other) await tx.user.update({ where: { id: a.userId }, data: { role: "citizen" } });
    }
    if (a.kind === "office" && LEADER_OFFICES.includes(a.detail) && a.user.role === "leader") {
      const other = await tx.affiliation.findFirst({ where: { userId: a.userId, kind: "office", detail: { in: LEADER_OFFICES }, revokedAt: null, id: { not: a.id } } });
      if (!other) await tx.user.update({ where: { id: a.userId }, data: { role: "citizen" } });
    }
    await audit(by.id, "affiliation.revoke", `affiliation:${a.id}`, { reason: r }, tx);
  });
}
