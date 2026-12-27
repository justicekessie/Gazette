import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { amendmentsScope } from "@/lib/permissions";
import { db } from "@/lib/db";
import { stageLabel } from "@/lib/domain";
import { DeskHead } from "@/components/Desk";
import { CommitteeDesk } from "./CommitteeDesk";

export const metadata: Metadata = { title: "Committee" };
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const fmt = (d: Date, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) => d.toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });

export default async function CommitteePage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/merge/committee");
  const scope = await amendmentsScope(user);
  if (scope !== "all" && !scope.length) notFound();
  const bills = await db.bill.findMany({
    where: { track: "gazetted", ...(scope === "all" ? {} : { committee: { in: scope } }), stage: { notIn: ["passed", "assent"] } },
    orderBy: { title: "asc" },
    include: {
      committeeReport: { select: { status: true, updatedAt: true } },
      hearings: { orderBy: { receivedAt: "desc" } },
      interestDeclarations: { orderBy: { createdAt: "desc" } },
      extensionRequests: { orderBy: { createdAt: "desc" } },
    },
  });
  const committees = scope === "all" ? [...new Set(bills.map((b) => b.committee).filter(Boolean))] : scope;
  const sittings = await db.committeeSitting.findMany({ where: { committee: { in: committees } }, orderBy: { date: "desc" }, take: 40 });
  const now = Date.now();
  const overdue = bills.filter((b) => b.reportDueAt && b.reportDueAt.getTime() < now && b.stage === "committee").length;
  const evidence = bills.flatMap((b) => b.hearings.map((h) => ({ ...h, bill: b.title })));
  const declarations = bills.flatMap((b) => b.interestDeclarations.map((d) => ({ ...d, bill: b.title })));
  const extensions = bills.flatMap((b) => b.extensionRequests.map((x) => ({ ...x, bill: b.title })));

  const track = (b: (typeof bills)[number]) => {
    const r = b.committeeReport?.status;
    return [
      { t: "Referred", done: true },
      { t: "Evidence taken", done: b.hearings.length > 0 },
      { t: "Report drafted", done: !!r },
      { t: "Signed off", done: r === "ready" || r === "laid" },
      { t: "Laid", done: r === "laid" },
    ];
  };
  const due = (b: (typeof bills)[number]) => {
    if (!b.reportDueAt) return { text: "No report date set", tone: "" };
    const d = Math.round((b.reportDueAt.getTime() - now) / DAY);
    if (b.committeeReport?.status === "laid") return { text: `Report laid · was due ${fmt(b.reportDueAt)}`, tone: "ok" };
    if (d < 0) return { text: `Overdue by ${-d} day${d === -1 ? "" : "s"}`, tone: "late" };
    return { text: d === 0 ? "Due today" : `Due in ${d} day${d === 1 ? "" : "s"} · ${fmt(b.reportDueAt)}`, tone: d <= 7 ? "soon" : "" };
  };

  return (
    <div className="desk-page cm">
      <DeskHead
        kicker={<>Committee · {scope === "all" ? "Office of the Clerk, all committees" : scope.join(" and ")}</>}
        title={<>{bills.length === 1 ? "One bill" : `${bills.length} bills`} before the committee{committees.length === 1 ? "" : "s"}.</>}
        figures={[{ n: sittings.length, label: "sittings minuted" }, { n: evidence.length, label: "memoranda and hearings" }, { n: bills.filter((b) => b.committeeReport?.status === "ready").length, label: "reports ready to lay" }, { n: overdue, label: "reports overdue", tone: overdue ? "red" : undefined }]}
        aside="Committee meetings are public under the Standing Orders. Everything recorded here appears on the bill’s Parliamentary record."
      />

      <section className="cm-business">
        <div className="cm-h"><h2>The committee’s business</h2><span>Each bill’s report, from referral to the House</span></div>
        {bills.length ? bills.map((b) => {
          const t = track(b), dd = due(b), next = t.findIndex((x) => !x.done);
          return (
            <article key={b.id} className="cm-bill">
              <div className="cm-bill-main">
                <span className="cm-k">{stageLabel(b.stage)} · {b.committee}</span>
                <h3><Link href={`/bills/${b.slug}`}>{b.title}</Link></h3>
                <ol className="cm-track" aria-label="Report progress">
                  {t.map((x, i) => <li key={x.t} className={`${x.done ? "done" : ""}${i === next ? " now" : ""}`}><i aria-hidden />{x.t}</li>)}
                </ol>
              </div>
              <div className="cm-bill-side">
                <span className={`cm-due ${dd.tone}`}>{dd.text}</span>
                <span className="cm-counts">{b.hearings.length === 1 ? "1 memorandum or hearing" : `${b.hearings.length} memoranda and hearings`} · {b.interestDeclarations.length} declaration{b.interestDeclarations.length === 1 ? "" : "s"}</span>
                <Link className="btn sm primary" href={`/merge/report/${b.slug}`}>{b.committeeReport ? "Open the report" : "Build the report"}</Link>
              </div>
            </article>
          );
        }) : <p className="dr-quiet">No bill is before the committee.</p>}
      </section>

      <div className="cm-grid">
        <div>
          <CommitteeDesk committees={committees} bills={bills.map((b) => ({ slug: b.slug, title: b.title }))} />
          <section className="cm-minutes">
            <div className="cm-h"><h2>The minute book</h2><span>{sittings.length} sitting{sittings.length === 1 ? "" : "s"}</span></div>
            {sittings.length ? sittings.map((s) => {
              const present = JSON.parse(s.attendance) as string[];
              return (
                <article key={s.id} className="cm-minute">
                  <div className="opx-date" aria-hidden><span>{fmt(s.date, { weekday: "short" })}</span><b>{fmt(s.date, { day: "numeric" })}</b><span>{fmt(s.date, { month: "short" })}</span></div>
                  <div className="cm-minute-body">
                    <div className="cm-minute-top"><span className="cm-k">{s.committee}</span><span className={`cm-quorum ${s.quorum ? "yes" : "no"}`}>{s.quorum ? "Quorum" : "No quorum"}</span></div>
                    <p className="cm-agenda">{s.agenda || "No agenda recorded."}</p>
                    {present.length > 0 && <p className="cm-present"><span>Present</span>{present.join(" · ")}</p>}
                    {s.minutes && <p className="cm-text">{s.minutes}</p>}
                  </div>
                </article>
              );
            }) : <p className="dr-quiet">No sitting has been minuted yet. Record the first one above.</p>}
          </section>
        </div>

        <aside className="cm-side">
          <section className="cm-reg">
            <div className="cm-h"><h2>Evidence</h2><span>{evidence.length}</span></div>
            {evidence.length ? evidence.slice(0, 12).map((h) => (
              <article key={h.id} className="cm-ev">
                <div className="cm-ev-top"><span className={`cm-tag ${h.kind}`}>{h.kind === "hearing" ? "Hearing" : "Memorandum"}</span><span>{fmt(h.receivedAt)}</span></div>
                <b>{h.fromName}</b>
                <p>{h.summary}</p>
                <span className="cm-bill-ref">{h.bill}</span>
              </article>
            )) : <p className="dr-quiet">No memoranda or hearings yet.</p>}
          </section>
          <section className="cm-reg">
            <div className="cm-h"><h2>Declarations of interest</h2><span>{declarations.length}</span></div>
            {declarations.length ? declarations.map((d) => (
              <div key={d.id} className="cm-decl"><b>{d.name}</b><span>{d.note}</span><em>{d.bill}</em></div>
            )) : <p className="dr-quiet">No member has declared an interest.</p>}
          </section>
          <section className="cm-reg">
            <div className="cm-h"><h2>More time from the Speaker</h2><span>{extensions.length}</span></div>
            {extensions.length ? extensions.map((x) => (
              <div key={x.id} className={`cm-ext ${x.status}`}>
                <div className="cm-ev-top"><span className={`cm-tag ext-${x.status}`}>{x.status === "pending" ? "Waiting" : x.status === "granted" ? "Granted" : "Refused"}</span><span>to {fmt(x.newDueAt)}</span></div>
                <b>{x.bill}</b><p>{x.reason}</p>{x.decisionNote && <p className="cm-note">The Speaker: {x.decisionNote}</p>}
              </div>
            )) : <p className="dr-quiet">No request for more time.</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}
