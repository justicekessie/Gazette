"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { SpeakerDesk } from "@/lib/services/gazettement";
import { DRAFT_STAGES, HOUSE_STAGES, stageLabel } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { certifyUrgencyAction, decideGazettementAction, referBillAction } from "./actions";
import { GazettementPack } from "@/components/GazettementPack";
import { useToast } from "@/components/Toaster";

type Req = SpeakerDesk["queue"]["open"][number];
type Early = SpeakerDesk["early"][number];
type Res = { ok: true } | { ok: false; error: string };

function useRun(onDone: (m: string) => void) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<Res>, msg: string) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error); onDone(msg); });
  return { run, pending, error };
}

function Decision({ r, onDone }: { r: Req; onDone: (m: string) => void }) {
  const [clear, setClear] = useState<"" | "yes" | "no">(r.flags.some((f) => f.level === "conflict") ? "" : "yes");
  const [view, setView] = useState("");
  const [reason, setReason] = useState("");
  const { run, pending, error } = useRun(onDone);
  const ready = r.clerkCheckedAt && r.committeeAdvice;
  const decide = (decision: "approve" | "return" | "decline") => run(() => decideGazettementAction(r.id, { decision, article108Clear: clear === "yes", article108View: view, reason }),
    decision === "approve" ? "Approved. The Clerk will arrange publication." : decision === "return" ? "Returned to the sponsors with your comments." : "Declined. The sponsors have been told why.");
  return (
    <div className="card" style={{ padding: 16, marginBottom: 14 }}>
      <GazettementPack r={r} />
      <div className="desk-action">
        {r.status === "approved" ? <div className="faint">You approved this on {r.decidedAt && fmtDate(r.decidedAt)}. Waiting for the Clerk to record the Gazette notice.</div>
          : !ready ? <div className="faint">{r.clerkCheckedAt ? "Waiting for the Clerk to record the committee’s advice." : "Waiting for the Clerk to check the pack."}</div> : (
          <>
            <b>Article 108 determination</b>
            <div className="row" style={{ gap: 14 }}>
              <label className="radio-row"><input type="radio" name={`a108-${r.id}`} checked={clear === "yes"} onChange={() => setClear("yes")} /> No tax or charge on public funds</label>
              <label className="radio-row"><input type="radio" name={`a108-${r.id}`} checked={clear === "no"} onChange={() => setClear("no")} /> Offends Article 108</label>
            </div>
            <input aria-label="Article 108 reason" value={view} onChange={(e) => setView(e.target.value)} placeholder="Short reason for the determination" />
            <b>Decision</b>
            <textarea aria-label="Reason for the sponsors" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, shown to the sponsors and on the public record" rows={3} />
            <div className="row" style={{ gap: 6 }}>
              <button className="btn primary sm" disabled={pending || clear !== "yes"} onClick={() => decide("approve")}>Approve for gazettement</button>
              <button className="btn sm" disabled={pending || !clear} onClick={() => decide("return")}>Return with comments</button>
              <button className="btn sm danger" disabled={pending || !clear} onClick={() => decide("decline")}>Decline</button>
            </div>
          </>
        )}
        {error && <div className="err" role="alert">{error}</div>}
      </div>
    </div>
  );
}

function EarlyRow({ b, onDone }: { b: Early; onDone: (m: string) => void }) {
  const [committee, setCommittee] = useState(b.committee);
  const [reason, setReason] = useState("");
  const { run, pending, error } = useRun(onDone);
  return (
    <tr>
      <td><Link href={`/bills/${b.slug}`}><b>{b.title}</b></Link><div className="faint" style={{ fontSize: 12 }}>{stageLabel(b.stage)} · gazetted {b.gazettedAt && fmtDate(b.gazettedAt)}</div></td>
      <td>{b.earliestFirstReading && fmtDate(b.earliestFirstReading)}{b.urgent && <div><span className="pill red">Certified urgent</span></div>}</td>
      <td>
        <div className="row" style={{ gap: 4 }}><input aria-label="Committee" value={committee} onChange={(e) => setCommittee(e.target.value)} placeholder="Committee" style={{ minWidth: 180 }} />
          <button className="btn sm" disabled={pending || committee === b.committee} onClick={() => run(() => referBillAction(b.slug, committee), "Referral recorded.")}>Refer</button></div>
      </td>
      <td>
        {b.urgent ? <button className="btn sm" disabled={pending} onClick={() => run(() => certifyUrgencyAction(b.slug, false, ""), "Urgency withdrawn.")}>Withdraw urgency</button> : (
          <div className="row" style={{ gap: 4 }}><input aria-label="Reason for urgency" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" />
            <button className="btn sm" disabled={pending} onClick={() => run(() => certifyUrgencyAction(b.slug, true, reason), "Certified urgent.")}>Certify urgent</button></div>
        )}
        {error && <div className="err">{error}</div>}
      </td>
    </tr>
  );
}

export function SpeakerDeskView({ d }: { d: SpeakerDesk }) {
  const router = useRouter();
  const toast = useToast();
  const done = (m: string) => { toast(m, "check"); router.refresh(); };
  const waiting = d.queue.open.filter((r) => r.status === "submitted" && r.committeeAdvice).length;
  return (
    <div className="page" style={{ maxWidth: 1040 }}>
      <div className="row"><h1 style={{ margin: 0 }}>Speaker’s Desk</h1><span className="spacer" /><Link className="btn sm" href="/dashboard">Appointments and participation</Link></div>
      <p className="muted">The Speaker decides and refers; the Speaker does not draft or moderate. Every decision here is recorded with its reason.</p>
      <div className="pipeline-pair">
        <div className="card" style={{ padding: 14 }}><b>Drafts (Track A)</b><div className="mini-pipe">{DRAFT_STAGES.map((s) => <div key={s.key}><span>{d.pipeline.drafts[s.key] ?? 0}</span>{s.label}</div>)}</div></div>
        <div className="card" style={{ padding: 14 }}><b>Before the House (Track B)</b><div className="mini-pipe">{HOUSE_STAGES.map((s) => <div key={s.key}><span>{d.pipeline.house[s.key] ?? 0}</span>{s.label}</div>)}</div></div>
      </div>
      <h2>Gazettement requests {waiting > 0 && <span className="pill gold">{waiting} for your decision</span>}</h2>
      {d.queue.open.length ? d.queue.open.map((r) => <Decision key={r.id} r={r} onDone={done} />) : <div className="empty">No requests.</div>}
      <h2>Bills awaiting first reading</h2>
      <p className="faint" style={{ marginTop: -6 }}>Article 106(2)(b): first reading is at least 14 days after the Gazette, unless you certify the bill urgent (Order 160). Choose the committee each bill goes to.</p>
      {d.early.length ? (
        <table className="t"><thead><tr><th>Bill</th><th>Earliest first reading</th><th>Referral</th><th>Urgency</th></tr></thead>
          <tbody>{d.early.map((b) => <EarlyRow key={b.slug} b={b} onDone={done} />)}</tbody></table>
      ) : <div className="empty">None.</div>}
    </div>
  );
}
