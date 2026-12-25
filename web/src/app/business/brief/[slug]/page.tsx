import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canPlanBusiness, isMP } from "@/lib/permissions";
import { db } from "@/lib/db";
import { HOUSE_STAGES, OUTCOME_LABEL, REGIONS, stageIndex, stageLabel } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { fingerprint } from "@/lib/fingerprint";
import { Fingerprint, FingerprintLegend, RegionTiles, Split, StageRail } from "@/components/viz";
import { PrintButton } from "./PrintButton";

export const metadata: Metadata = { title: "Briefing pack" };
export const dynamic = "force-dynamic";

export default async function Brief({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await currentUser();
  if (!user) redirect(`/signin?next=/business/brief/${slug}`);
  if (!((await canPlanBusiness(user)) || (await isMP(user)))) notFound();
  const bill = await db.bill.findUnique({ where: { slug }, include: { clauses: { orderBy: { order: "asc" }, select: { id: true, num: true, heading: true } } } });
  if (!bill || bill.track !== "gazetted") notFound();
  const [fp, votes, byRegion, themes, open, decisions, minority, proposals] = await Promise.all([
    fingerprint(bill.id),
    db.clauseVote.groupBy({ by: ["clauseId", "stance"], where: { billId: bill.id, user: { verifiedAt: { not: null } } }, _count: { _all: true } }),
    db.user.groupBy({ by: ["region"], where: { verifiedAt: { not: null }, clauseVotes: { some: { billId: bill.id } } }, _count: { _all: true } }),
    db.theme.findMany({ where: { billId: bill.id, status: "published", count: { gte: 10 } }, orderBy: { count: "desc" }, take: 6, include: { clause: { select: { num: true } } } }),
    db.changeRequest.findMany({ where: { billId: bill.id, status: "open" }, include: { clause: { select: { num: true } } } }),
    db.decision.findMany({ where: { billId: bill.id, targetType: "change_request" }, include: { clause: { select: { num: true } } } }),
    db.minorityStatement.count({ where: { billId: bill.id, withdrawnAt: null } }),
    db.proposal.count({ where: { billId: bill.id, parentId: null, moderation: "visible" } }),
  ]);
  const people = byRegion.reduce((n, r) => n + r._count._all, 0);
  const rows = bill.clauses.map((c) => {
    const n = (s: string) => votes.find((v) => v.clauseId === c.id && v.stance === s)?._count._all ?? 0;
    const support = n("support"), oppose = n("oppose"), unsure = n("unsure"), total = support + oppose + unsure;
    return { ...c, support, oppose, unsure, total };
  });
  const pct = (a: number, t: number) => (t ? `${Math.round((a / t) * 100)}%` : "—");
  return (
    <div className="howto brief">
      <header className="ideas-head">
        <div>
          <div className="kicker">Briefing pack for Members · {fmtDate(new Date())}</div>
          <h1>{bill.title}</h1>
          <p className="dek">{bill.summary}</p>
          <p className="muted" style={{ fontSize: 12.5 }}>Sponsor: {bill.sponsor} · {bill.committee} · now at {stageLabel(bill.stage)}{bill.reportDueAt ? ` · committee report due ${fmtDate(bill.reportDueAt)}` : ""}</p>
        </div>
        <div className="row" style={{ gap: 6 }}><PrintButton /><Link className="btn" href={`/bills/${slug}`}>The bill</Link></div>
      </header>
      <div className="brief-grid">
        <section className="rec-sec">
          <h2 className="eyebrow">Where it stands</h2>
          <StageRail stages={HOUSE_STAGES.map((s) => s.label)} current={stageIndex(bill.stage)} />
          <h2 className="eyebrow" style={{ marginTop: 22 }}>The bill at a glance</h2>
          <Fingerprint bars={fp} height={70} counts axis />
          <FingerprintLegend />
        </section>
        <section className="rec-sec">
          <h2 className="eyebrow">Public input</h2>
          <dl className="lead-stats">
            <div><dd>{fmtNum(people)}</dd><dt>verified people voted on clauses</dt></div>
            <div><dd>{proposals}</dd><dt>citizen proposals</dt></div>
            <div><dd>{open.length}</dd><dt>change requests open</dt></div>
            <div><dd>{minority}</dd><dt>minority statements</dt></div>
          </dl>
          {themes.length > 0 && <><h2 className="eyebrow">Main concerns</h2><div className="themes">{themes.map((t) => <div key={t.id} className="theme-row"><span>{t.label}{t.clause ? <em> · clause {t.clause.num}</em> : null}</span><b>{fmtNum(t.count)}</b><i><u style={{ width: `${(t.count / themes[0].count) * 100}%` }} /></i></div>)}</div></>}
        </section>
      </div>
      <section className="rec-sec">
        <div className="np-head"><h2>How verified people voted, clause by clause</h2><span>Shares shown once 10 or more have voted on a clause</span></div>
        <div className="t-wrap"><table className="dt">
          <thead><tr><th>Clause</th><th style={{ width: "34%" }}>Support · unsure · oppose</th><th>Support</th><th>Oppose</th><th>Votes</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td>{r.num}. {r.heading}</td>
              <td>{r.total >= 10 ? <Split parts={[{ n: r.support, tone: "green", label: "Support" }, { n: r.unsure, tone: "grey", label: "Unsure" }, { n: r.oppose, tone: "red", label: "Oppose" }]} /> : <span className="muted">Fewer than 10 votes</span>}</td>
              <td className="num">{r.total >= 10 ? pct(r.support, r.total) : "—"}</td><td className="num">{r.total >= 10 ? pct(r.oppose, r.total) : "—"}</td><td className="num">{r.total}</td></tr>
          ))}</tbody>
        </table></div>
      </section>
      <div className="brief-grid">
        <section className="rec-sec">
          <h2 className="eyebrow">Who took part, by region</h2>
          <RegionTiles values={Object.fromEntries(REGIONS.map((r) => [r, byRegion.find((x) => x.region === r)?._count._all ?? 0]))} unit=" people" />
        </section>
        <section className="rec-sec">
          <h2 className="eyebrow">Amendments</h2>
          {open.length > 0 && <div className="kv">{open.map((c) => <div key={c.code}><span>{c.code} · clause {c.clause.num} · {c.title}</span><b className="warn-t">Open</b></div>)}</div>}
          {decisions.length > 0 && <div className="kv" style={{ marginTop: 8 }}>{decisions.map((d) => <div key={d.id}><span>{d.targetRef} · clause {d.clause.num}</span><b className={d.outcome === "not_adopted" ? "bad-t" : "ok-t"}>{OUTCOME_LABEL[d.outcome]}</b></div>)}</div>}
          {!open.length && !decisions.length && <p className="panel-sub">No change requests yet.</p>}
          <p className="panel-sub"><Link href={`/bills/${slug}/marshalled`}>Marshalled list</Link> · <Link href={`/insights?bill=${slug}`}>Parliamentary record</Link></p>
        </section>
      </div>
      <p className="panel-sub">Figures are the views of verified people who chose to take part. They are not a scientific poll.</p>
    </div>
  );
}
