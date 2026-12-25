import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideGazettement } from "@/lib/permissions";
import { speakerDesk } from "@/lib/services/gazettement";
import { DRAFT_STAGES, HOUSE_STAGES } from "@/lib/domain";
import { DeskHead, Panel } from "@/components/Desk";
import { SpeakerDeskView } from "./SpeakerDesk";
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
    return <div className="spipe">{stages.map((s) => <div key={s.key}><span>{s.label}</span><i><b style={{ width: `${((counts[s.key] ?? 0) / max) * 100}%` }} /></i><em>{counts[s.key] ?? 0}</em></div>)}</div>;
  };
  return (
    <div className="desk-page">
      <DeskHead
        kicker="Speaker’s Desk"
        title={(() => { const n = waiting + pendingNotices.length + extensions.length; return n ? <>{n === 1 ? "One decision awaits" : `${n} decisions await`} you.</> : "No decision awaits you."; })()}
        figures={[{ n: waiting, label: "gazettement requests", tone: waiting ? "gold" : undefined }, { n: pendingNotices.length, label: "notices to admit", tone: pendingNotices.length ? "gold" : undefined }, { n: d.early.length, label: "awaiting first reading" }, { n: before, label: "before the House" }, { n: urgent.length, label: "certified urgent", tone: urgent.length ? "red" : undefined }]}
        aside="The Speaker decides and refers; the Speaker does not draft or moderate. Every decision here is recorded with its reason."
      />
      <div className="desk-grid main-side">
        <div className="desk-col"><SpeakerDeskView d={d} />
          <SpeakerExtras
            bills={atCommittee.map((b) => ({ slug: b.slug, title: b.title, committee: b.committee, reportDueAt: ymd(b.reportDueAt), overdue: !!b.reportDueAt && b.reportDueAt < now && b.stage === "committee" }))}
            extensions={extensions.map((x) => ({ id: x.id, bill: x.bill.title, current: ymd(x.bill.reportDueAt), newDueAt: ymd(x.newDueAt)!, reason: x.reason }))}
            notices={pendingNotices.map((n) => ({ id: n.id, kind: n.kind, title: n.title, text: n.text, by: n.by, bill: n.bill }))} />
        </div>
        <div className="desk-col">
          <Panel title="Before the House" sub="Bills at each stage (Track B)."><Pipe stages={HOUSE_STAGES} counts={d.pipeline.house} /></Panel>
          <Panel title="Members’ drafts" sub="Track A, counted by stage only: the text stays with the sponsors until they ask you to gazette it."><Pipe stages={DRAFT_STAGES} counts={d.pipeline.drafts} /></Panel>
          <Panel dark title="Certified urgent">
            {urgent.length ? urgent.map((b) => <p key={b.slug} style={{ fontSize: 12.5, margin: "0 0 6px" }}><Link href={`/bills/${b.slug}`}>{b.title}</Link></p>) : <p style={{ fontSize: 12, margin: 0 }}>None this meeting. Certifying a bill shortens its public input window; the bill’s page tells the public why.</p>}
          </Panel>
          <Link className="btn" href="/dashboard">Appointments and participation →</Link>
        </div>
      </div>
    </div>
  );
}
