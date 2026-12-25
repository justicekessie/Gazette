"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { SpeakerDesk } from "@/lib/services/gazettement";
import { stageLabel } from "@/lib/domain";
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
    <div className="desk-tool">
      <h2 className="eyebrow">Awaiting your determination {waiting > 0 && <span className="eyebrow-n">{waiting}</span>}</h2>
      {d.queue.open.length ? d.queue.open.map((r) => <Decision key={r.id} r={r} onDone={done} />) : <div className="need-empty">No gazettement requests are open.</div>}
      <FirstReadings early={d.early} />
      <h2 className="eyebrow" style={{ marginTop: 22 }}>Referral and urgency</h2>
      <p className="panel-sub" style={{ marginTop: -4, marginBottom: 10 }}>Article 106(2)(b): first reading is at least 14 days after the Gazette, unless you certify the bill urgent (Order 160). Choose the committee each bill goes to.</p>
      {d.early.length ? (
        <div className="t-wrap"><table className="t"><thead><tr><th>Bill</th><th>Earliest first reading</th><th>Referral</th><th>Urgency</th></tr></thead>
          <tbody>{d.early.map((b) => <EarlyRow key={b.slug} b={b} onDone={done} />)}</tbody></table></div>
      ) : <div className="need-empty">No bills are waiting for first reading.</div>}
    </div>
  );
}

/** The next twenty sitting days (weekdays), one lane per bill: grey inside the 14-day window, green when eligible, a ring on the date set. */
function FirstReadings({ early }: { early: Early[] }) {
  if (!early.length) return null;
  const days: Date[] = [];
  const d = new Date(); d.setHours(12, 0, 0, 0);
  while (days.length < 20) { if (d.getDay() !== 0 && d.getDay() !== 6) days.push(new Date(d)); d.setDate(d.getDate() + 1); }
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  return (
    <section className="panel fr-cal">
      <div className="panel-head"><div><h2 className="eyebrow">First readings · next 20 sitting days</h2><p className="panel-sub">Grey: within 14 clear days of the Gazette. Green: may be read. Ring: date set.</p></div></div>
      <div className="t-wrap">
        <div className="fr-grid" style={{ gridTemplateColumns: `minmax(170px,1.4fr) repeat(${days.length},minmax(18px,1fr))` }}>
          <span />
          {days.map((x) => <span key={x.toISOString()} className={`fr-day ${x.getDay() === 1 ? "mon" : ""}`}>{x.getDay() === 1 ? <b>{x.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</b> : x.getDate()}</span>)}
          {early.map((b) => {
            const earliest = b.earliestFirstReading ? new Date(b.earliestFirstReading) : null;
            const set = b.firstReadingAt ? new Date(b.firstReadingAt) : null;
            return [
              <span key={b.slug} className="fr-bill"><Link href={`/bills/${b.slug}`}>{b.title.replace(/, \d{4}$/, "")}</Link><span className="sub">{b.urgent ? "Certified urgent" : earliest ? `Eligible from ${fmtDate(earliest)}` : "Not gazetted"}</span></span>,
              ...days.map((x) => <span key={b.slug + x.toISOString()} title={x.toDateString()} className={`fr-cell ${earliest && x >= earliest ? "ok" : "wait"} ${b.urgent ? "urgent" : ""} ${set && same(set, x) ? "set" : ""}`} />),
            ];
          })}
        </div>
      </div>
    </section>
  );
}
