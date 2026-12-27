import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideAmendment } from "@/lib/permissions";
import { db } from "@/lib/db";
import { compileReport, reportRecord } from "@/lib/services/committee";
import { DeskHead } from "@/components/Desk";
import { OUTCOME_LABEL } from "@/lib/domain";
import { ReportBuilder } from "./ReportBuilder";

export const metadata: Metadata = { title: "Committee report" };
export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await currentUser();
  if (!user) redirect(`/signin?next=/merge/report/${slug}`);
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || !(await canDecideAmendment(user, bill))) notFound();
  const r = (await reportRecord(slug))!;
  const draft = compileReport(r);
  return (
    <div className="desk-page">
      <DeskHead kicker={<><Link href="/merge/committee">Committee</Link> · report builder</>} title={<>Report on the {r.bill.title}</>}
        figures={[{ n: r.decisions.filter((d) => d.outcome !== "not_adopted").length, label: "amendments recommended" }, { n: r.hearings.length, label: "memoranda and hearings" }, { n: r.input.people, label: "verified people voted" }]}
        aside="The first draft is written from the record: decisions and their reasons, public input, evidence and declarations. Edit it, then mark it ready. The Clerk lays it before the House." />
      <div className="ed-facts" aria-label="From the record">
        <span><b>{r.sittings.length}</b> sittings recorded</span>
        <span><b>{r.input.proposals}</b> citizen proposals</span>
        <span><b>{r.input.answered}</b> with a response</span>
        <span><b>{r.minority.length}</b> minority statements</span>
        <span><b>{r.declarations.length}</b> declarations</span>
        <span className="ed-facts-dec">{r.decisions.length ? <>Decisions: {r.decisions.map((d) => <b key={d.code} className={d.outcome === "not_adopted" ? "bad-t" : "ok-t"}>{d.code} {OUTCOME_LABEL[d.outcome].toLowerCase()}</b>)}</> : <>No decisions yet. <Link href="/merge">Decide change requests</Link> first.</>}</span>
      </div>
      <ReportBuilder slug={slug} initial={r.report?.body ?? draft} compiled={draft} status={r.report?.status ?? null} readyAt={r.report?.readyAt ?? null} />
    </div>
  );
}
