"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import * as A from "@/app/desk-actions";

type Bill = { slug: string; title: string; committee: string; reportDueAt: string | null; overdue: boolean };
type Ext = { id: string; bill: string; current: string | null; newDueAt: string; reason: string };
type Notice = { id: string; kind: string; title: string; text: string; by: string; bill: { slug: string; title: string } | null };

export function SpeakerExtras({ bills, extensions, notices }: { bills: Bill[]; extensions: Ext[]; notices: Notice[] }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [dates, setDates] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error ?? "Something went wrong."); toast(ok, "check"); router.refresh(); });
  return (
    <>
      {error && <div className="err" role="alert">{error}</div>}
      <section className="panel" style={{ marginTop: 20 }}>
        <div className="panel-head"><div><h2 className="eyebrow">Notices to admit {notices.length > 0 && <span className="eyebrow-n">{notices.length}</span>}</h2><p className="panel-sub">Motions, questions and statements Members have given notice of. Admitted notices go to the Business Committee and the Clerk.</p></div></div>
        {notices.length ? notices.map((n) => (
          <article key={n.id} className="notice">
            <div className="row" style={{ gap: 8 }}><span className="st">{n.kind}</span><b className="serif">{n.title}</b><span className="spacer" /><span className="muted">{n.by}</span></div>
            <p>{n.text}</p>{n.bill && <p className="muted">On the <Link href={`/bills/${n.bill.slug}`}>{n.bill.title}</Link></p>}
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.decideNoticeAction(n.id, true), "Admitted")}>Admit</button>
              <input type="text" aria-label="Reason for not admitting" placeholder="Reason, if not admitted" value={why[n.id] ?? ""} onChange={(e) => setWhy({ ...why, [n.id]: e.target.value })} style={{ flex: 1, minWidth: 220 }} />
              <button className="btn sm" disabled={pending} onClick={() => run(() => A.decideNoticeAction(n.id, false, why[n.id]), "Not admitted. The Member has been told why.")}>Do not admit</button>
            </div>
          </article>
        )) : <p className="need-empty">No notices are waiting.</p>}
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head"><div><h2 className="eyebrow">Committee reports: deadlines</h2><p className="panel-sub">Set the date each committee must report by. Committees can ask you for more time.</p></div><Link className="btn sm" href="/speaker/rulings">Rulings →</Link></div>
        {extensions.map((x) => (
          <article key={x.id} className="notice ext">
            <b>More time asked: {x.bill}</b>
            <p>From {x.current ?? "no date"} to <b>{x.newDueAt}</b>. {x.reason}</p>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.decideExtensionAction(x.id, true, why[x.id]), "More time granted")}>Grant</button>
              <input type="text" aria-label="Note to the committee" placeholder="Note to the committee (optional)" value={why[x.id] ?? ""} onChange={(e) => setWhy({ ...why, [x.id]: e.target.value })} style={{ flex: 1, minWidth: 200 }} />
              <button className="btn sm" disabled={pending} onClick={() => run(() => A.decideExtensionAction(x.id, false, why[x.id]), "Refused. The deadline stands.")}>Refuse</button>
            </div>
          </article>
        ))}
        {bills.length > 0 && <div className="t-wrap"><table className="dt">
          <thead><tr><th>Bill</th><th>Committee</th><th>Report due</th><th /></tr></thead>
          <tbody>{bills.map((b) => (
            <tr key={b.slug}><td className="serif"><Link href={`/bills/${b.slug}`}>{b.title}</Link></td><td>{b.committee}</td>
              <td className={b.overdue ? "bad-t" : ""}>{b.reportDueAt ?? "Not set"}{b.overdue ? " · overdue" : ""}</td>
              <td><div className="row" style={{ gap: 4 }}><input type="date" aria-label={`Report date for ${b.title}`} value={dates[b.slug] ?? ""} onChange={(e) => setDates({ ...dates, [b.slug]: e.target.value })} /><button className="btn sm" disabled={pending || !dates[b.slug]} onClick={() => run(() => A.setReportDeadlineAction(b.slug, dates[b.slug]), "Deadline set")}>Set</button></div></td></tr>
          ))}</tbody>
        </table></div>}
        {!bills.length && <p className="panel-sub">No bill is before a committee.</p>}
      </section>
    </>
  );
}
