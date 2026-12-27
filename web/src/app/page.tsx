import { consultationDrafts, homeBills, platformStats } from "@/lib/queries";
import { fingerprints } from "@/lib/fingerprint";
import { db } from "@/lib/db";
import { HomeClient } from "./HomeClient";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [bills, stats, drafts] = await Promise.all([homeBills(), platformStats(), consultationDrafts()]);
  const fp = await fingerprints(bills.map((b) => b.id));
  // The lead story: the open bill with the most people taking part.
  const lead = [...bills].filter((b) => b.open).sort((a, b) => b.participants - a.participants)[0] ?? bills[0] ?? null;
  const leadExtra = lead ? await (async () => {
    const [top, openCRs, total, answered, clausesWithProposals] = await Promise.all([
      db.proposal.findFirst({ where: { billId: lead.id, parentId: null, moderation: "visible" }, orderBy: { supportCount: "desc" }, include: { clause: { select: { num: true } }, links: { select: { changeRequest: { select: { code: true } } } } } }),
      db.changeRequest.count({ where: { billId: lead.id, status: "open" } }),
      db.proposal.count({ where: { billId: lead.id, parentId: null, moderation: "visible" } }),
      db.proposal.count({ where: { billId: lead.id, parentId: null, moderation: "visible", status: { not: "under_review" } } }),
      db.proposal.groupBy({ by: ["clauseId"], where: { billId: lead.id, parentId: null, moderation: "visible" } }),
    ]);
    return {
      top: top ? { text: top.type === "delete" || !top.text ? top.reason : top.text, reason: top.reason, type: top.type, num: top.clause.num, support: top.supportCount, cr: top.links[0]?.changeRequest.code ?? null } : null,
      openCRs, proposals: total, clauses: clausesWithProposals.length, answeredPct: total ? Math.round((answered / total) * 100) : 0,
    };
  })() : null;
  return <HomeClient bills={bills.map((b) => ({ ...b, fp: fp.get(b.id) ?? [] }))} stats={stats} drafts={drafts} leadSlug={lead?.slug ?? null} lead={leadExtra} today={new Date().toISOString()} />;
}
