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
    <article className="sp-case">
      <div className="sp-case-bar"><span className="sp-k">The pack</span><em>{r.bill.title}</em></div>
      <div className="sp-pack"><GazettementPack r={r} /></div>
      <div className="sp-det">
        {r.status === "approved" ? <p className="sp-wait">You approved this on {r.decidedAt && fmtDate(r.decidedAt)}. Waiting for the Clerk to record the Gazette notice.</p>
          : !ready ? <p className="sp-wait">{r.clerkCheckedAt ? "Waiting for the Clerk to record the committee’s advice." : "Waiting for the Clerk to check the pack."}</p> : (
          <>
            <span className="sp-k">The Chair’s determination · <a href="/law/constitution#art_108" target="_blank" rel="noreferrer" className="sp-law">Read article 108 ↗</a></span>
            <div className="sp-108" role="radiogroup" aria-label="Article 108">
              <button type="button" role="radio" aria-checked={clear === "yes"} className={`sp-108-opt ok${clear === "yes" ? " on" : ""}`} onClick={() => setClear("yes")}><span aria-hidden>✓</span><b>No tax or charge on public funds</b><em>Article 108 is not engaged</em></button>
              <button type="button" role="radio" aria-checked={clear === "no"} className={`sp-108-opt bad${clear === "no" ? " on" : ""}`} onClick={() => setClear("no")}><span aria-hidden>✕</span><b>Offends Article 108</b><em>A private member cannot bring it</em></button>
            </div>
            <input className="sp-line" aria-label="Article 108 reason" value={view} onChange={(e) => setView(e.target.value)} placeholder="Short reason for the determination" />
            <div className="sp-memo">
              <label className="sp-k" htmlFor={`rs-${r.id}`}>Reason for the sponsors and the public record</label>
              <textarea id={`rs-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The pack is complete and the committee advises that the Bill may proceed." rows={3} />
            </div>
            <div className="sp-acts">
              <button className="btn primary" disabled={pending || clear !== "yes"} onClick={() => decide("approve")}>Approve for gazettement</button>
              <button className="btn" disabled={pending || !clear} onClick={() => decide("return")}>Return with comments</button>
              <button className="btn danger" disabled={pending || !clear} onClick={() => decide("decline")}>Decline</button>
            </div>
          </>
        )}
        {error && <div className="err" role="alert">{error}</div>}
      </div>
    </article>
  );
}

function EarlyRow({ b, onDone }: { b: Early; onDone: (m: string) => void }) {
  const [committee, setCommittee] = useState(b.committee);
  const [reason, setReason] = useState("");
  const { run, pending, error } = useRun(onDone);
  const e = b.earliestFirstReading ? new Date(b.earliestFirstReading) : null;
  return (
    <article className="sp-ref">
      <div className="opx-date" aria-hidden title="Earliest first reading">{e ? <><span>{e.toLocaleDateString("en-GB", { weekday: "short" })}</span><b>{e.getDate()}</b><span>{e.toLocaleDateString("en-GB", { month: "short" })}</span></> : <b>—</b>}</div>
      <div className="sp-ref-main">
        <Link href={`/bills/${b.slug}`} className="sp-ref-t">{b.title}</Link>
        <span className="sp-ref-m">{stageLabel(b.stage)} · gazetted {b.gazettedAt && fmtDate(b.gazettedAt)} · earliest first reading {e ? fmtDate(e) : "not set"}{b.urgent && <b className="sp-urgent"> · Certified urgent</b>}</span>
        <div className="sp-ref-acts">
          <div className="sp-ref-f"><span className="sp-k">Refer to</span><input aria-label="Committee" value={committee} onChange={(ev) => setCommittee(ev.target.value)} placeholder="Committee" /><button className="btn sm" disabled={pending || committee === b.committee} onClick={() => run(() => referBillAction(b.slug, committee), "Referral recorded.")}>Refer</button></div>
          <div className="sp-ref-f">{b.urgent ? <button className="btn sm" disabled={pending} onClick={() => run(() => certifyUrgencyAction(b.slug, false, ""), "Urgency withdrawn.")}>Withdraw urgency</button> : <><span className="sp-k">Urgency</span><input aria-label="Reason for urgency" value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="Reason, if urgent" /><button className="btn sm" disabled={pending} onClick={() => run(() => certifyUrgencyAction(b.slug, true, reason), "Certified urgent.")}>Certify</button></>}</div>
        </div>
        {error && <div className="err">{error}</div>}
      </div>
    </article>
  );
}

function useDone() {
  const router = useRouter();
  const toast = useToast();
  return (m: string) => { toast(m, "check"); router.refresh(); };
}

/** Gazettement requests awaiting the Chair's determination. */
export function Determinations({ d }: { d: SpeakerDesk }) {
  const done = useDone();
  return d.queue.open.length ? <>{d.queue.open.map((r) => <Decision key={r.id} r={r} onDone={done} />)}</> : <p className="dr-quiet">No gazettement request is open.</p>;
}

/** First readings, referral to committee and certificates of urgency. */
export function Referrals({ d }: { d: SpeakerDesk }) {
  const done = useDone();
  return (
    <>
      <FirstReadings early={d.early} />
      {d.early.length ? d.early.map((b) => <EarlyRow key={b.slug} b={b} onDone={done} />) : <p className="dr-quiet">No bill is waiting for first reading.</p>}
    </>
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
    <section className="sp-cal fr-cal">
      <div className="sp-cal-h"><span className="sp-k">The next twenty sitting days</span><span className="sp-legend"><i className="wait" /> within 14 clear days <i className="ok" /> may be read <i className="set" /> date set</span></div>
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
