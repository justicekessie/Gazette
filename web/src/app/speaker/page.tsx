import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideGazettement } from "@/lib/permissions";
import { speakerDesk } from "@/lib/services/gazettement";
import { DRAFT_STAGES, HOUSE_STAGES } from "@/lib/domain";
import { DeskHead } from "@/components/Desk";
import { Determinations, Referrals } from "./SpeakerDesk";
import { SpeakerExtras } from "./SpeakerExtras";
import { db } from "@/lib/db";
import { notices as listNotices } from "@/lib/services/speaker";

export const metadata: Metadata = { title: "Speaker's Desk" };
export const dynamic = "force-dynamic";

export default async function Speaker() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/speaker");
  if (!canDecideGazettement(user)) notFound();
  const d = await speakerDesk();
  const now = new Date(), ymd = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
  const [atCommittee, extensions, pendingNotices] = await Promise.all([
    db.bill.findMany({ where: { track: "gazetted", stage: { in: ["first_reading", "committee"] } }, orderBy: { reportDueAt: "asc" }, select: { slug: true, title: true, committee: true, reportDueAt: true, stage: true } }),
    db.extensionRequest.findMany({ where: { status: "pending" }, include: { bill: { select: { title: true, reportDueAt: true } } }, orderBy: { createdAt: "asc" } }),
    listNotices({ status: "pending" }),
  ]);
  const waiting = d.queue.open.filter((r) => r.status === "submitted" && r.committeeAdvice).length;
  const urgent = d.early.filter((b) => b.urgent);
  const before = HOUSE_STAGES.slice(2, 8).reduce((n, s) => n + (d.pipeline.house[s.key] ?? 0), 0);
  const Pipe = ({ stages, counts }: { stages: readonly { key: string; label: string }[]; counts: Record<string, number> }) => {
    const max = Math.max(1, ...stages.map((s) => counts[s.key] ?? 0));
    return <div className="sp-pipe">{stages.map((s) => { const n = counts[s.key] ?? 0; return <div key={s.key} className={n ? "" : "zero"}><span>{s.label}</span><i><b style={{ width: `${(n / max) * 100}%` }} /></i><em>{n}</em></div>; })}</div>;
  };
  const bills = atCommittee.map((b) => ({ slug: b.slug, title: b.title, committee: b.committee, reportDueAt: ymd(b.reportDueAt), overdue: !!b.reportDueAt && b.reportDueAt < now && b.stage === "committee" }));
  const exts = extensions.map((x) => ({ id: x.id, bill: x.bill.title, current: ymd(x.bill.reportDueAt), newDueAt: ymd(x.newDueAt)!, reason: x.reason }));
  const nots = pendingNotices.map((n) => ({ id: n.id, kind: n.kind, title: n.title, text: n.text, by: n.by, bill: n.bill }));
  const SECTIONS = [
    { id: "determinations", t: "Determinations", n: waiting, sub: "Members’ bills asking to be gazetted, with the Article 108 question" },
    { id: "notices", t: "Notices", n: nots.length, sub: "Motions, questions and statements to admit to the Order Paper" },
    { id: "time", t: "More time", n: exts.length, sub: "Committees asking to report later" },
    { id: "referrals", t: "Referrals", n: d.early.length, sub: "First reading, committee referral and certificates of urgency (Article 106(2)(b))" },
    { id: "deadlines", t: "Deadlines", n: bills.filter((b) => b.overdue).length, sub: "The date each committee must report by" },
  ];
  const Head = ({ i }: { i: number }) => <div className="cm-h sp-h" id={SECTIONS[i].id}><h2>{SECTIONS[i].t}</h2><span>{SECTIONS[i].sub}</span></div>;
  return (
    <div className="desk-page cm sp">
      <DeskHead
        kicker="Speaker’s Desk"
        title={(() => { const n = waiting + pendingNotices.length + extensions.length; return n ? <>{n === 1 ? "One decision awaits" : `${n} decisions await`} the Chair.</> : "No decision awaits the Chair."; })()}
        figures={[{ n: waiting, label: "to determine", tone: waiting ? "gold" : undefined }, { n: pendingNotices.length, label: "notices to admit", tone: pendingNotices.length ? "gold" : undefined }, { n: d.early.length, label: "awaiting first reading" }, { n: before, label: "before the House" }, { n: urgent.length, label: "certified urgent", tone: urgent.length ? "red" : undefined }]}
        aside="The Speaker decides and refers; the Speaker does not draft or moderate. Every decision here is recorded with its reason."
      />
      <nav className="sp-nav" aria-label="The Chair’s business">
        <span className="sp-k">The Chair’s business</span>
        {SECTIONS.map((x) => <a key={x.id} href={`#${x.id}`} className={x.n ? "has" : ""}>{x.t}<b>{x.n}</b></a>)}
      </nav>
      <div className="sp-grid">
        <div className="sp-main">
          <section><Head i={0} /><Determinations d={d} /></section>
          <section><Head i={1} /><SpeakerExtras only="notices" notices={nots} /></section>
          <section><Head i={2} /><SpeakerExtras only="time" extensions={exts} /></section>
          <section><Head i={3} /><Referrals d={d} /></section>
          <section><Head i={4} /><SpeakerExtras only="deadlines" bills={bills} /></section>
        </div>
        <aside className="sp-side">
          <section className="sp-glance">
            <span className="sp-k">The House at a glance</span>
            <h3>Before the House</h3>
            <Pipe stages={HOUSE_STAGES} counts={d.pipeline.house} />
            <h3>Members’ drafts</h3>
            <p className="sp-glance-note">Counted by stage only: the text stays with the sponsors until they ask you to gazette it.</p>
            <Pipe stages={DRAFT_STAGES} counts={d.pipeline.drafts} />
          </section>
          <section className="sp-side-card">
            <span className="sp-k">Certified urgent</span>
            {urgent.length ? urgent.map((b) => <Link key={b.slug} href={`/bills/${b.slug}`} className="sp-ref-t">{b.title}</Link>) : <p>None this meeting. Certifying a bill shortens its public input window; the bill’s page tells the public why.</p>}
          </section>
          <section className="sp-side-card sp-rulings">
            <span className="sp-k">Rulings from the Chair</span>
            <p>Rulings on points of order, admissibility and Article 108, kept as precedent and published.</p>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><Link className="btn sm primary" href="/speaker/rulings">Record a ruling</Link><Link className="btn sm" href="/rulings">The register</Link></div>
          </section>
          <Link className="sp-more" href="/dashboard">Appointments and participation →</Link>
        </aside>
      </div>
    </div>
  );
}
