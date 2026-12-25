import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { draftingBills } from "@/lib/queries";
import { db } from "@/lib/db";
import { HOUSE_STAGES, stageIndex, stageLabel } from "@/lib/domain";
import { fingerprints } from "@/lib/fingerprint";
import { DeskHead } from "@/components/Desk";
import { Fingerprint, FingerprintLegend, StageRail } from "@/components/viz";

export const metadata: Metadata = { title: "Drafting Room" };
export const dynamic = "force-dynamic";

export default async function DraftingIndex() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/drafting");
  const list = await draftingBills(user);
  if (list.length === 1) redirect(`/drafting/${list[0].slug}`);
  const bills = await db.bill.findMany({ where: { slug: { in: list.map((b) => b.slug) } }, orderBy: { gazettedAt: "desc" }, include: { _count: { select: { changeRequests: { where: { status: "open" } }, proposals: { where: { parentId: null, moderation: "visible", status: "under_review" } } } } } });
  const fp = await fingerprints(bills.map((b) => b.id));
  return (
    <div className="desk-page">
      <DeskHead kicker="Drafting Room" title={bills.length ? "Choose a bill to draft change requests on." : "You are not appointed to draft any bill."}
        figures={[{ n: bills.length, label: "bills" }, { n: bills.reduce((n, b) => n + b._count.proposals, 0), label: "proposals under review" }, { n: bills.reduce((n, b) => n + b._count.changeRequests, 0), label: "change requests open" }]}
        aside="Turn citizen proposals into change requests for the committee. Leadership appoints drafters for each bill." />
      <div className="draft-cards">
        {bills.map((b) => (
          <Link key={b.slug} href={`/drafting/${b.slug}`} className="panel draft-card">
            <span className="kicker">{stageLabel(b.stage)} · {b.committee}</span>
            <h3>{b.title}</h3>
            <Fingerprint bars={fp.get(b.id) ?? []} height={44} axis />
            <StageRail stages={HOUSE_STAGES.map((s) => s.label)} current={stageIndex(b.stage)} labels={false} compact />
            <span className="muted" style={{ fontSize: 12 }}>{b._count.proposals} proposals under review · {b._count.changeRequests} change requests open</span>
          </Link>
        ))}
      </div>
      {bills.length > 0 && <FingerprintLegend />}
    </div>
  );
}
