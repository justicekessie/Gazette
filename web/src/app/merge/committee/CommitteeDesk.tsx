"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import * as A from "@/app/desk-actions";

const today = () => new Date().toISOString().slice(0, 10);

export function CommitteeDesk({ committees, bills }: { committees: string[]; bills: { slug: string; title: string }[] }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, reset?: () => void) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error ?? "Something went wrong."); toast(ok, "check"); reset?.(); router.refresh(); });
  const [s, setS] = useState({ committee: committees[0] ?? "", date: today(), agenda: "", attendance: "", quorum: true, minutes: "" });
  const [h, setH] = useState({ billSlug: bills[0]?.slug ?? "", kind: "memorandum", fromName: "", summary: "", receivedAt: today() });
  const [d, setD] = useState({ billSlug: bills[0]?.slug ?? "", name: "", note: "" });
  const [x, setX] = useState({ billSlug: bills[0]?.slug ?? "", newDueAt: "", reason: "" });
  return (
    <div className="cd-forms">
      {error && <div className="err" role="alert">{error}</div>}
      <section className="panel">
        <h2 className="eyebrow">Record a sitting</h2>
        <div className="field cd-grid">
          <div><label htmlFor="cs-c">Committee</label><select id="cs-c" value={s.committee} onChange={(e) => setS({ ...s, committee: e.target.value })}>{committees.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label htmlFor="cs-d">Date</label><input id="cs-d" type="date" value={s.date} onChange={(e) => setS({ ...s, date: e.target.value })} /></div>
          <div className="wide"><label htmlFor="cs-a">Agenda</label><input id="cs-a" type="text" value={s.agenda} onChange={(e) => setS({ ...s, agenda: e.target.value })} placeholder="e.g. Consideration of clauses 4 to 7; memorandum from the Open Data Coalition" /></div>
          <div className="wide"><label htmlFor="cs-p">Members present, one per line</label><textarea id="cs-p" rows={3} value={s.attendance} onChange={(e) => setS({ ...s, attendance: e.target.value })} /></div>
          <div className="wide"><label htmlFor="cs-m">Minutes</label><textarea id="cs-m" rows={3} value={s.minutes} onChange={(e) => setS({ ...s, minutes: e.target.value })} /></div>
        </div>
        <label className="row" style={{ gap: 6, fontSize: 13, margin: "8px 0" }}><input type="checkbox" checked={s.quorum} onChange={(e) => setS({ ...s, quorum: e.target.checked })} /> A quorum was present</label>
        <button className="btn sm primary" disabled={pending || !s.committee} onClick={() => run(() => A.recordCommitteeSittingAction({ ...s, attendance: s.attendance.split("\n") }), "Sitting recorded", () => setS({ ...s, agenda: "", attendance: "", minutes: "" }))}>Record sitting</button>
      </section>
      <section className="panel">
        <h2 className="eyebrow">Evidence received</h2>
        <div className="field cd-grid">
          <div><label htmlFor="h-b">Bill</label><select id="h-b" value={h.billSlug} onChange={(e) => setH({ ...h, billSlug: e.target.value })}>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select></div>
          <div><label htmlFor="h-k">Kind</label><select id="h-k" value={h.kind} onChange={(e) => setH({ ...h, kind: e.target.value })}><option value="memorandum">Written memorandum</option><option value="hearing">Public hearing</option></select></div>
          <div><label htmlFor="h-f">From</label><input id="h-f" type="text" value={h.fromName} onChange={(e) => setH({ ...h, fromName: e.target.value })} placeholder="Organisation or person" /></div>
          <div><label htmlFor="h-r">Received</label><input id="h-r" type="date" value={h.receivedAt} onChange={(e) => setH({ ...h, receivedAt: e.target.value })} /></div>
          <div className="wide"><label htmlFor="h-s">Summary</label><textarea id="h-s" rows={3} value={h.summary} onChange={(e) => setH({ ...h, summary: e.target.value })} /></div>
        </div>
        <button className="btn sm" disabled={pending || !h.billSlug} onClick={() => run(() => A.recordHearingAction(h), "Evidence recorded", () => setH({ ...h, fromName: "", summary: "" }))}>Record evidence</button>
      </section>
      <section className="panel">
        <h2 className="eyebrow">Declarations of interest</h2>
        <div className="field cd-grid">
          <div><label htmlFor="d-b">Bill</label><select id="d-b" value={d.billSlug} onChange={(e) => setD({ ...d, billSlug: e.target.value })}>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select></div>
          <div><label htmlFor="d-n">Member</label><input id="d-n" type="text" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Hon. …" /></div>
          <div className="wide"><label htmlFor="d-t">Interest</label><input id="d-t" type="text" value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="e.g. Director of a data analytics company" /></div>
        </div>
        <button className="btn sm" disabled={pending || !d.billSlug} onClick={() => run(() => A.declareInterestAction(d), "Declaration recorded", () => setD({ ...d, name: "", note: "" }))}>Record declaration</button>
      </section>
      <section className="panel">
        <h2 className="eyebrow">Ask the Speaker for more time</h2>
        <div className="field cd-grid">
          <div><label htmlFor="x-b">Bill</label><select id="x-b" value={x.billSlug} onChange={(e) => setX({ ...x, billSlug: e.target.value })}>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select></div>
          <div><label htmlFor="x-d">Report by</label><input id="x-d" type="date" value={x.newDueAt} onChange={(e) => setX({ ...x, newDueAt: e.target.value })} /></div>
          <div className="wide"><label htmlFor="x-r">Why the committee needs more time</label><textarea id="x-r" rows={2} value={x.reason} onChange={(e) => setX({ ...x, reason: e.target.value })} /></div>
        </div>
        <button className="btn sm" disabled={pending || !x.billSlug || !x.newDueAt} onClick={() => run(() => A.requestExtensionAction(x.billSlug, { newDueAt: x.newDueAt, reason: x.reason }), "Request sent to the Speaker", () => setX({ ...x, reason: "" }))}>Send request</button>
      </section>
    </div>
  );
}
