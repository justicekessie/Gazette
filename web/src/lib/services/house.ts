/**
 * Phase 6: House business and the people around it.
 *  - Bill ideas: anyone (except neutral officials) files an idea; a verified MP adopts it as a draft,
 *    and the originator stays credited.
 *  - Minority statements: MPs who dissent from a committee's report put their view on the record.
 *  - Business planner: what House leaders can put on the Order Paper, and a draft business statement.
 *  - Caucus view: drafts sponsored by a caucus's MPs; private drafts show only that they exist and their stage.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { CAUCUSES, GAZETTE_NOTICE_DAYS, HOUSE_STAGES, publicName, stageIndex, stageLabel } from "../domain";
import { canAdoptBillIdea, canFileBillIdea, canModerate, canSeeBill, ensure, isMP, leaderCaucus } from "../permissions";
import { normaliseSpace } from "../text";
import { ruleScreen } from "../ai/screening";
import { audit } from "./audit";
import { followersOf, notify } from "./notifications";
import { startDraft } from "./drafts";

const DAY = 86_400_000;

/* ---------- bill ideas ---------- */

export const IDEA_LIMITS = { titleMin: 8, titleMax: 120, problemMin: 40, proposalMin: 40, textMax: 3000, perDay: 5 } as const;

function screenIdea(text: string) {
  const flags = ruleScreen(text);
  if (flags.length) throw new DomainError(`Please edit your idea before filing it. ${flags[0].reason} Bill ideas are public, so leave out contact details and links.`);
}

export async function fileIdea(user: User, input: { title: string; problem: string; proposal: string; tags?: string }) {
  ensure(canFileBillIdea(user), "Officials stay neutral and can't file bill ideas.");
  const title = normaliseSpace(input.title ?? "");
  const problem = (input.problem ?? "").trim();
  const proposal = (input.proposal ?? "").trim();
  if (title.length < IDEA_LIMITS.titleMin || title.length > IDEA_LIMITS.titleMax) throw new DomainError(`Give the idea a short title (${IDEA_LIMITS.titleMin} to ${IDEA_LIMITS.titleMax} characters).`);
  if (problem.length < IDEA_LIMITS.problemMin) throw new DomainError("Describe the problem in a few sentences (at least 40 characters).");
  if (proposal.length < IDEA_LIMITS.proposalMin) throw new DomainError("Describe what the law should do (at least 40 characters).");
  if (problem.length > IDEA_LIMITS.textMax || proposal.length > IDEA_LIMITS.textMax) throw new DomainError("Keep each part under 3,000 characters.");
  screenIdea(`${title}\n${problem}\n${proposal}`);
  const today = await db.billIdea.count({ where: { authorId: user.id, createdAt: { gt: new Date(Date.now() - DAY) } } });
  if (today >= IDEA_LIMITS.perDay) throw new DomainError("You can file up to 5 ideas a day.", "rate_limited");
  const tags = (input.tags ?? "").split(",").map((t) => normaliseSpace(t)).filter(Boolean).slice(0, 4).map((t) => t.slice(0, 30)).join(",");
  return db.billIdea.create({ data: { authorId: user.id, title, problem, proposal, tags } });
}

/** The author withdraws their idea, or a moderator closes one that breaks the rules. */
export async function closeIdea(user: User, id: string, reason = "") {
  const idea = await db.billIdea.findUnique({ where: { id } });
  if (!idea) throw new DomainError("Idea not found.", "not_found");
  const mod = canModerate(user);
  ensure(idea.authorId === user.id || mod, "Only the person who filed this idea can withdraw it.");
  if (idea.status !== "open") throw new DomainError("Only open ideas can be closed.", "conflict");
  const r = normaliseSpace(reason);
  if (mod && idea.authorId !== user.id && r.length < 10) throw new DomainError("Give the reason for closing this idea.");
  await db.$transaction(async (tx) => {
    await tx.billIdea.update({ where: { id }, data: { status: "closed" } });
    if (idea.authorId !== user.id) {
      await notify(tx, [idea.authorId], { type: "moderation", link: "/ideas", title: "Your bill idea was closed", body: `“${idea.title}”: ${r}` });
      await audit(user.id, "idea.close", `idea:${id}`, { reason: r }, tx);
    }
  });
}

/** A verified MP adopts an idea: it starts a draft with the MP as lead sponsor, and credits the idea's author. */
export async function adoptIdea(mp: User, id: string, input: { title?: string } = {}) {
  ensure(await canAdoptBillIdea(mp), "Only verified MPs can adopt a bill idea.");
  const idea = await db.billIdea.findUnique({ where: { id }, include: { author: true } });
  if (!idea) throw new DomainError("Idea not found.", "not_found");
  if (idea.status !== "open") throw new DomainError("This idea has already been adopted or closed.", "conflict");
  let title = normaliseSpace(input.title || idea.title);
  if (!/\bBill\b/.test(title)) title = `${title.replace(/[.!?]+$/, "")} Bill`;
  if (!/\d{4}$/.test(title)) title = `${title}, ${new Date().getUTCFullYear()}`;
  const summary = `${idea.proposal.slice(0, 600)}${idea.proposal.length > 600 ? "…" : ""}`.replace(/\s+/g, " ");
  const bill = await startDraft(mp, { title, summary: summary.length >= 10 ? summary : idea.title });
  await db.$transaction(async (tx) => {
    // Guard against two MPs adopting at once: only the first update wins.
    const n = await tx.billIdea.updateMany({ where: { id, status: "open" }, data: { status: "adopted", adoptedBillId: bill.id, adoptedById: mp.id } });
    if (!n.count) throw new DomainError("Another MP adopted this idea a moment ago.", "conflict");
    const memo = { policy: "", defects: idea.problem, remedy: idea.proposal, need: "" };
    await tx.bill.update({ where: { id: bill.id }, data: { memorandum: JSON.stringify(memo), tags: idea.tags } });
    await notify(tx, [idea.authorId], { type: "idea_adopted", link: "/ideas", title: "An MP adopted your bill idea", body: `${publicName(mp)} is drafting “${idea.title}” as a private member’s bill. You are credited as the originator.` });
    await audit(mp.id, "idea.adopt", `bill:${bill.id}`, { idea: id }, tx);
  }).catch(async (e) => {
    // Roll back the draft we just started if the idea could not be claimed.
    await db.bill.delete({ where: { id: bill.id } }).catch(() => undefined);
    throw e;
  });
  return bill;
}

export async function ideasList(viewer: User | null, filter: "open" | "adopted" | "mine" = "open") {
  const where = filter === "mine" ? { authorId: viewer?.id ?? "-" } : { status: filter };
  const rows = await db.billIdea.findMany({
    where, orderBy: { createdAt: "desc" }, take: 100,
    include: { author: true, adoptedBy: true, adoptedBill: { select: { slug: true, title: true, stage: true, track: true, visibility: true, id: true } } },
  });
  return Promise.all(rows.map(async (i) => {
    const bill = i.adoptedBill && (await canSeeBill(viewer, i.adoptedBill)) ? i.adoptedBill : null;
    return {
      id: i.id, title: i.title, problem: i.problem, proposal: i.proposal, status: i.status,
      tags: i.tags ? i.tags.split(",") : [], createdAt: i.createdAt.toISOString(),
      author: publicName(i.author), mine: !!viewer && i.authorId === viewer.id,
      adoptedBy: i.adoptedBy ? i.adoptedBy.fullName ?? publicName(i.adoptedBy) : null,
      bill: bill ? { slug: bill.slug, title: bill.title, stage: stageLabel(bill.stage, bill.track), draft: bill.track === "draft" } : null,
      adoptedStage: i.adoptedBill ? stageLabel(i.adoptedBill.stage, i.adoptedBill.track) : null,
    };
  }));
}
export type IdeaItem = Awaited<ReturnType<typeof ideasList>>[number];

/* ---------- minority statements ---------- */

/** Stages at which a committee report exists: laid, and every stage after it. */
const REPORT_STAGES = HOUSE_STAGES.slice(stageIndex("report_laid")).map((s) => s.key) as string[];

export async function fileMinorityStatement(mp: User, slug: string, input: { body: string; joinedBy?: string }) {
  ensure(await isMP(mp), "Only verified MPs can file a minority statement.");
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  if (!REPORT_STAGES.includes(bill.stage)) throw new DomainError("A minority statement responds to the committee's report, which hasn't been laid yet.", "conflict");
  const body = (input.body ?? "").trim();
  if (body.length < 80) throw new DomainError("Set out the minority view in at least 80 characters.");
  if (body.length > 6000) throw new DomainError("Keep the statement under 6,000 characters.");
  screenIdea(body);
  const joinedBy = normaliseSpace(input.joinedBy ?? "").slice(0, 400);
  if (await db.minorityStatement.findFirst({ where: { billId: bill.id, authorId: mp.id, withdrawnAt: null } }))
    throw new DomainError("You already have a minority statement on this bill. Withdraw it to file a new one.", "conflict");
  return db.$transaction(async (tx) => {
    const st = await tx.minorityStatement.create({ data: { billId: bill.id, authorId: mp.id, body, joinedBy } });
    await notify(tx, await followersOf(tx, bill.id), { type: "bill_updated", link: `/bills/${bill.slug}?tab=log`, title: `Minority statement on ${bill.title}`, body: `${mp.fullName ?? publicName(mp)} filed a minority view on the committee's report.` });
    await audit(mp.id, "minority_statement.file", `bill:${bill.id}`, { status: "filed" }, tx);
    return st;
  });
}

export async function withdrawMinorityStatement(mp: User, id: string) {
  const st = await db.minorityStatement.findUnique({ where: { id } });
  if (!st || st.withdrawnAt) throw new DomainError("Statement not found.", "not_found");
  ensure(st.authorId === mp.id, "Only its author can withdraw a minority statement.");
  await db.$transaction(async (tx) => {
    await tx.minorityStatement.update({ where: { id }, data: { withdrawnAt: new Date() } });
    await audit(mp.id, "minority_statement.withdraw", `bill:${st.billId}`, { status: "withdrawn" }, tx);
  });
}

export async function minorityStatements(billId: string, viewer: User | null) {
  const rows = await db.minorityStatement.findMany({
    where: { billId, withdrawnAt: null }, orderBy: { createdAt: "asc" },
    include: { author: { include: { affiliations: { where: { kind: "mp", verifiedAt: { not: null }, revokedAt: null } } } } },
  });
  return rows.map((r) => ({
    id: r.id, body: r.body, joinedBy: r.joinedBy, createdAt: r.createdAt.toISOString(), mine: !!viewer && viewer.id === r.authorId,
    author: r.author.fullName ?? publicName(r.author),
    seat: r.author.affiliations[0] ? `MP for ${r.author.affiliations[0].detail}` : null,
  }));
}
export type MinorityStatementItem = Awaited<ReturnType<typeof minorityStatements>>[number];

/* ---------- business planner ---------- */

/** What can go on the Order Paper next for a bill at each House stage. */
const NEXT_ITEM: Record<string, { item: string; section: string } | undefined> = {
  gazetted: { item: "First Reading", section: "Presentation and First Reading of Bills" },
  public_input: { item: "First Reading", section: "Presentation and First Reading of Bills" },
  committee: { item: "Laying of the committee's report", section: "Laying of Papers" },
  report_laid: { item: "Second Reading", section: "Motions: Second Reading" },
  second_reading: { item: "Consideration Stage", section: "Consideration Stage of Bills" },
  consideration: { item: "Third Reading", section: "Motions: Third Reading" },
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const human = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Bills eligible for the Order Paper in the week starting `weekOf` (YYYY-MM-DD, a Monday or any day),
 * with blockers explained. Eligible means the procedure allows it by the end of that week.
 */
export async function businessPlanner(weekOf?: string) {
  const start = weekOf && /^\d{4}-\d{2}-\d{2}$/.test(weekOf) ? new Date(`${weekOf}T00:00:00Z`) : new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(start.getTime())) throw new DomainError("Choose a valid week.");
  const end = new Date(start.getTime() + 4 * DAY); // Tuesday to Friday sittings fall within Monday + 4 days
  const bills = await db.bill.findMany({
    where: { track: "gazetted", stage: { in: Object.keys(NEXT_ITEM) } },
    orderBy: { gazettedAt: "asc" },
    include: { changeRequests: { where: { status: "open" }, select: { id: true } }, minorityStatements: { where: { withdrawnAt: null }, select: { id: true } } },
  });
  const items = bills.map((b) => {
    const next = NEXT_ITEM[b.stage]!;
    const notes: string[] = [];
    let earliest: Date | null = null;
    let eligible = true;
    if (b.stage === "gazetted" || b.stage === "public_input") {
      earliest = b.gazettedAt ? new Date(b.gazettedAt.getTime() + (b.urgent ? 0 : GAZETTE_NOTICE_DAYS) * DAY) : null;
      if (!earliest) { eligible = false; notes.push("No Gazette date recorded."); }
      else if (earliest > end) { eligible = false; notes.push(`The ${GAZETTE_NOTICE_DAYS}-day notice runs until ${human(earliest)} (Article 106(2)(b)).`); }
      if (b.urgent) notes.push("Certified urgent by the Speaker: the 14-day notice does not apply.");
      if (b.inputClosesAt && b.inputClosesAt > start) notes.push(`Public input is open until ${human(b.inputClosesAt)}.`);
      if (!b.committee) notes.push("The Speaker has not yet named the committee for referral.");
    }
    if (b.stage === "committee" && b.changeRequests.length) { eligible = false; notes.push(`${b.changeRequests.length} amendment${b.changeRequests.length === 1 ? "" : "s"} still before the committee.`); }
    if (b.stage === "report_laid" && b.minorityStatements.length) notes.push(`${b.minorityStatements.length} minority statement${b.minorityStatements.length === 1 ? "" : "s"} filed on the report.`);
    return {
      slug: b.slug, title: b.title, sponsor: b.sponsor, committee: b.committee, billType: b.billType, stage: stageLabel(b.stage), stageKey: b.stage,
      item: next.item, section: next.section, eligible, earliest: earliest ? earliest.toISOString() : null, notes,
    };
  });
  return { weekOf: ymd(start), weekEnds: ymd(end), items };
}
export type BusinessPlan = Awaited<ReturnType<typeof businessPlanner>>;

/* ---------- caucus view ---------- */

/**
 * Drafts sponsored by a caucus's MPs. Public drafts, and drafts the viewer can open, show title and sponsors;
 * the rest show only that a draft exists and its stage, because the text belongs to its sponsors.
 */
export async function caucusDrafts(viewer: User, requested?: string) {
  const own = await leaderCaucus(viewer);
  const neutral = ["speaker", "clerk", "admin"].includes(viewer.role);
  const caucus = own ?? (requested && (CAUCUSES as readonly string[]).includes(requested) ? requested : neutral ? "majority" : null);
  if (!caucus) throw new DomainError("Only House leaders see caucus drafts.", "forbidden");
  if (own && requested && requested !== own) throw new DomainError("You can see your own caucus's drafts only.", "forbidden");
  const bills = await db.bill.findMany({
    where: { track: "draft", sponsorships: { some: { acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null, user: { affiliations: { some: { kind: "mp", extra: caucus, verifiedAt: { not: null }, revokedAt: null } } } } } },
    orderBy: { createdAt: "desc" },
    include: { sponsorships: { where: { acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null }, include: { user: true } } },
  });
  const rows = await Promise.all(bills.map(async (b) => {
    const open = await canSeeBill(viewer, b);
    return {
      id: b.id, stage: stageLabel(b.stage, "draft"), stageKey: b.stage, visibility: b.visibility,
      title: open ? b.title : null, slug: open && b.visibility === "public" ? b.slug : null,
      workspace: open && b.visibility !== "public" ? b.slug : null,
      sponsors: open ? b.sponsorships.sort((x, y) => (x.role === "lead" ? -1 : y.role === "lead" ? 1 : 0)).map((s) => s.user?.fullName ?? s.name ?? "Sponsor") : null,
    };
  }));
  return { caucus, canSwitch: !own && neutral, rows };
}
export type CaucusDrafts = Awaited<ReturnType<typeof caucusDrafts>>;
