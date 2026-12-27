"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import * as A from "@/app/desk-actions";

type Bill = { slug: string; title: string; committee: string; reportDueAt: string | null; overdue: boolean };
type Ext = { id: string; bill: string; current: string | null; newDueAt: string; reason: string };
type Notice = { id: string; kind: string; title: string; text: string; by: string; bill: { slug: string; title: string } | null };

export function SpeakerExtras({ bills = [], extensions = [], notices = [], only = "notices" }: { bills?: Bill[]; extensions?: Ext[]; notices?: Notice[]; only?: "notices" | "time" | "deadlines" }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [dates, setDates] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error ?? "Something went wrong."); toast(ok, "check"); router.refresh(); });
  const deadlines = (
    bills.length ? bills.map((b) => (
      <div key={b.slug} className="sp-dl">
        <div className="sp-dl-main"><Link href={`/bills/${b.slug}`} className="sp-ref-t">{b.title}</Link><span className="sp-ref-m">{b.committee}</span></div>
        <span className={`sp-dl-due${b.overdue ? " late" : ""}`}>{b.reportDueAt ? `Due ${b.reportDueAt}` : "No date set"}{b.overdue ? " · overdue" : ""}</span>
        <div className="sp-ref-f"><input type="date" aria-label={`Report date for ${b.title}`} value={dates[b.slug] ?? ""} onChange={(e) => setDates({ ...dates, [b.slug]: e.target.value })} /><button className="btn sm" disabled={pending || !dates[b.slug]} onClick={() => run(() => A.setReportDeadlineAction(b.slug, dates[b.slug]), "Deadline set")}>Set</button></div>
      </div>
    )) : <p className="dr-quiet">No bill is before a committee.</p>
  );
  if (only === "deadlines") return <>{error && <div className="err" role="alert">{error}</div>}{deadlines}</>;
  if (only === "time") return (
    <>
      {error && <div className="err" role="alert">{error}</div>}
      {extensions.length ? extensions.map((x) => (
        <article key={x.id} className="sp-card">
          <div className="sp-card-top"><span className="cm-tag ext-pending">More time</span><span>from {x.current ?? "no date"} to <b>{x.newDueAt}</b></span></div>
          <h3>{x.bill}</h3>
          <p>{x.reason}</p>
          <div className="sp-acts">
            <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.decideExtensionAction(x.id, true, why[x.id]), "More time granted")}>Grant</button>
            <input type="text" aria-label="Note to the committee" placeholder="Note to the committee (optional)" value={why[x.id] ?? ""} onChange={(e) => setWhy({ ...why, [x.id]: e.target.value })} />
            <button className="btn sm" disabled={pending} onClick={() => run(() => A.decideExtensionAction(x.id, false, why[x.id]), "Refused. The deadline stands.")}>Refuse</button>
          </div>
        </article>
      )) : <p className="dr-quiet">No committee has asked for more time.</p>}
    </>
  );
  return (
    <>
      {error && <div className="err" role="alert">{error}</div>}
      {notices.length ? notices.map((n) => (
        <article key={n.id} className="sp-card">
          <div className="sp-card-top"><span className={`cm-tag nk-${n.kind}`}>{n.kind === "question" ? "Question" : n.kind === "motion" ? "Motion" : "Statement"}</span><span>{n.by}</span></div>
          <h3>{n.title}</h3>
          <p>{n.text}</p>
          {n.bill && <p className="sp-ref-m">On the <Link href={`/bills/${n.bill.slug}`}>{n.bill.title}</Link></p>}
          <div className="sp-acts">
            <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.decideNoticeAction(n.id, true), "Admitted")}>Admit</button>
            <input type="text" aria-label="Reason for not admitting" placeholder="Reason, if not admitted" value={why[n.id] ?? ""} onChange={(e) => setWhy({ ...why, [n.id]: e.target.value })} />
            <button className="btn sm" disabled={pending} onClick={() => run(() => A.decideNoticeAction(n.id, false, why[n.id]), "Not admitted. The Member has been told why.")}>Do not admit</button>
          </div>
        </article>
      )) : <p className="dr-quiet">No notice is waiting.</p>}
    </>
  );
}
