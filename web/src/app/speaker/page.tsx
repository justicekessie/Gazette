import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideGazettement } from "@/lib/permissions";
import { speakerDesk } from "@/lib/services/gazettement";
import { DRAFT_STAGES, HOUSE_STAGES } from "@/lib/domain";
import { DeskHead, Panel } from "@/components/Desk";
import { SpeakerDeskView } from "./SpeakerDesk";

export const metadata: Metadata = { title: "Speaker's Desk" };
export const dynamic = "force-dynamic";

export default async function Speaker() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/speaker");
  if (!canDecideGazettement(user)) notFound();
  const d = await speakerDesk();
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
        title={waiting ? <>{waiting === 1 ? "One determination awaits" : `${waiting} determinations await`} you.</> : "No determination awaits you."}
        figures={[{ n: waiting, label: "for your decision", tone: waiting ? "gold" : undefined }, { n: d.early.length, label: "awaiting first reading" }, { n: before, label: "before the House" }, { n: urgent.length, label: "certified urgent", tone: urgent.length ? "red" : undefined }]}
        aside="The Speaker decides and refers; the Speaker does not draft or moderate. Every decision here is recorded with its reason."
      />
      <div className="desk-grid main-side">
        <div className="desk-col"><SpeakerDeskView d={d} /></div>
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
