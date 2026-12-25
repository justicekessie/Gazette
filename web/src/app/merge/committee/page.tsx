import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { amendmentsScope } from "@/lib/permissions";
import { db } from "@/lib/db";
import { stageLabel } from "@/lib/domain";
import { DeskHead, Panel } from "@/components/Desk";
import { CommitteeDesk } from "./CommitteeDesk";

export const metadata: Metadata = { title: "Committee" };
export const dynamic = "force-dynamic";

export default async function CommitteePage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/merge/committee");
  const scope = await amendmentsScope(user);
  if (scope !== "all" && !scope.length) notFound();
  const bills = await db.bill.findMany({
    where: { track: "gazetted", ...(scope === "all" ? {} : { committee: { in: scope } }), stage: { notIn: ["passed", "assent"] } },
    orderBy: { title: "asc" }, include: { committeeReport: { select: { status: true } }, hearings: { orderBy: { receivedAt: "desc" } }, interestDeclarations: true },
  });
  const committees = scope === "all" ? [...new Set(bills.map((b) => b.committee).filter(Boolean))] : scope;
  const sittings = await db.committeeSitting.findMany({ where: { committee: { in: committees } }, orderBy: { date: "desc" }, take: 40 });
  const now = new Date();
  return (
    <div className="desk-page">
      <DeskHead
        kicker={<>Committee · {scope === "all" ? "Office of the Clerk, all committees" : scope.join(" and ")}</>}
        title={<>{bills.length === 1 ? "One bill" : `${bills.length} bills`} before the committee{committees.length === 1 ? "" : "s"}.</>}
        figures={[{ n: sittings.length, label: "sittings recorded" }, { n: bills.reduce((n, b) => n + b.hearings.length, 0), label: "memoranda and hearings" }, { n: bills.filter((b) => b.committeeReport?.status === "ready").length, label: "reports ready to lay" }, { n: bills.filter((b) => b.reportDueAt && b.reportDueAt < now && b.stage === "committee").length, label: "reports overdue", tone: bills.some((b) => b.reportDueAt && b.reportDueAt < now && b.stage === "committee") ? "red" : undefined }]}
        aside="Committee meetings are public under the Standing Orders. Everything recorded here appears on the bill’s Parliamentary record."
      />
      <div className="desk-grid main-side">
        <div className="desk-col">
          <section>
            <div className="np-head" style={{ marginBottom: 8 }}><h2>Bills and their reports</h2><span>Build each report from the record, then mark it ready for the Clerk to lay</span></div>
            {bills.map((b) => (
              <article key={b.id} className="panel mybill">
                <div className="mybill-top"><span className="kicker">{stageLabel(b.stage)} · {b.committee}</span><span className={b.reportDueAt && b.reportDueAt < now && b.stage === "committee" ? "bad-t" : "muted"}>{b.reportDueAt ? `Report due ${b.reportDueAt.toLocaleDateString("en-GB")}` : "No report date set"}</span></div>
                <h3><Link href={`/bills/${b.slug}`}>{b.title}</Link></h3>
                <div className="row" style={{ gap: 8, flexWrap: "wrap", fontSize: 12.5 }}>
                  <span className={`st ${b.committeeReport?.status === "laid" ? "amended" : b.committeeReport?.status === "ready" ? "debated" : "settled"}`}>{b.committeeReport ? { draft: "Report in draft", ready: "Report ready to lay", laid: "Report laid" }[b.committeeReport.status] : "No report yet"}</span>
                  <span className="muted">{b.hearings.length} memoranda and hearings · {b.interestDeclarations.length} declarations</span>
                  <span className="spacer" />
                  <Link className="btn sm primary" href={`/merge/report/${b.slug}`}>{b.committeeReport ? "Open the report" : "Build the report"}</Link>
                </div>
              </article>
            ))}
            {!bills.length && <p className="need-empty">No bill is before the committee.</p>}
          </section>
          <CommitteeDesk committees={committees} bills={bills.map((b) => ({ slug: b.slug, title: b.title }))} />
        </div>
        <div className="desk-col">
          <Panel title="Sittings">
            {sittings.length ? sittings.map((s) => (
              <details key={s.id} className="cs-row"><summary><b>{s.date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</b> · {s.committee}{s.quorum ? "" : <span className="bad-t"> · no quorum</span>}</summary>
                {s.agenda && <p><b>Agenda:</b> {s.agenda}</p>}<p><b>Present:</b> {(JSON.parse(s.attendance) as string[]).join(", ") || "not recorded"}</p>{s.minutes && <p>{s.minutes}</p>}
              </details>
            )) : <p className="panel-sub">No sittings recorded yet.</p>}
          </Panel>
          <Panel title="Evidence received">
            {bills.flatMap((b) => b.hearings.map((h) => ({ ...h, bill: b.title }))).slice(0, 10).map((h) => <div key={h.id} className="esc"><b>{h.fromName}</b> <span className="muted">· {h.kind} · {h.receivedAt.toLocaleDateString("en-GB")}</span><p>{h.summary}</p><span className="muted">{h.bill}</span></div>)}
            {!bills.some((b) => b.hearings.length) && <p className="panel-sub">No memoranda or hearings yet.</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
