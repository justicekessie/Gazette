import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideAmendment } from "@/lib/permissions";
import { db } from "@/lib/db";
import { compileReport, reportRecord } from "@/lib/services/committee";
import { DeskHead, Panel } from "@/components/Desk";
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
      <div className="desk-grid main-side">
        <div className="desk-col"><ReportBuilder slug={slug} initial={r.report?.body ?? draft} compiled={draft} status={r.report?.status ?? null} readyAt={r.report?.readyAt ?? null} /></div>
        <div className="desk-col">
          <Panel title="From the record">
            <div className="kv">
              <div><span>Sittings recorded</span><b>{r.sittings.length}</b></div>
              <div><span>Citizen proposals</span><b>{r.input.proposals}</b></div>
              <div><span>With a response</span><b>{r.input.answered}</b></div>
              <div><span>Minority statements</span><b>{r.minority.length}</b></div>
              <div><span>Declarations</span><b>{r.declarations.length}</b></div>
            </div>
          </Panel>
          <Panel title="Decisions">
            {r.decisions.length ? <div className="kv">{r.decisions.map((d) => <div key={d.code}><span>{d.code} · clause {d.num}</span><b className={d.outcome === "not_adopted" ? "bad-t" : "ok-t"}>{OUTCOME_LABEL[d.outcome]}</b></div>)}</div> : <p className="panel-sub">No decisions yet. <Link href="/merge">Decide change requests</Link> first.</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
