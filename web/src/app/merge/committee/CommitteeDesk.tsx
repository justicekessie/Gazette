"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import * as A from "@/app/desk-actions";

const today = () => new Date().toISOString().slice(0, 10);
type Tab = "sitting" | "evidence" | "declaration" | "time";
const TABS: [Tab, string, string][] = [
  ["sitting", "Sitting", "Minute a meeting of the committee"],
  ["evidence", "Evidence", "A memorandum or a public hearing"],
  ["declaration", "Declaration", "A member’s interest in a bill"],
  ["time", "More time", "Ask the Speaker to move the report date"],
];

/** One recording panel for the committee: sittings, evidence, declarations and requests for more time. */
export function CommitteeDesk({ committees, bills }: { committees: string[]; bills: { slug: string; title: string }[] }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("sitting");
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, reset?: () => void) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error ?? "Something went wrong."); toast(ok, "check"); reset?.(); router.refresh(); });
  const [s, setS] = useState({ committee: committees[0] ?? "", date: today(), agenda: "", attendance: "", quorum: true, minutes: "" });
  const [h, setH] = useState({ billSlug: bills[0]?.slug ?? "", kind: "memorandum", fromName: "", summary: "", receivedAt: today() });
  const [d, setD] = useState({ billSlug: bills[0]?.slug ?? "", name: "", note: "" });
  const [x, setX] = useState({ billSlug: bills[0]?.slug ?? "", newDueAt: "", reason: "" });
  const BillPick = ({ id, value, on }: { id: string; value: string; on: (v: string) => void }) => (
    <div><label htmlFor={id}>Bill</label><select id={id} value={value} onChange={(e) => on(e.target.value)}>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select></div>
  );
  return (
    <section className="cm-record">
      <div className="cm-record-bar">
        <span className="cm-k">Record</span>
        <div className="cm-tabs" role="tablist">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); setError(""); }}>{l}</button>)}
        </div>
      </div>
      <div className="cm-record-body">
        <p className="cm-record-sub">{TABS.find((t) => t[0] === tab)![2]}</p>
        {error && <div className="err" role="alert">{error}</div>}
        {tab === "sitting" && (
          <>
            <div className="field cd-grid">
              <div><label htmlFor="cs-c">Committee</label><select id="cs-c" value={s.committee} onChange={(e) => setS({ ...s, committee: e.target.value })}>{committees.map((c) => <option key={c}>{c}</option>)}</select></div>
              <div><label htmlFor="cs-d">Date</label><input id="cs-d" type="date" value={s.date} onChange={(e) => setS({ ...s, date: e.target.value })} /></div>
              <div className="wide"><label htmlFor="cs-a">Agenda</label><input id="cs-a" type="text" value={s.agenda} onChange={(e) => setS({ ...s, agenda: e.target.value })} placeholder="e.g. Consideration of clauses 4 to 7; memorandum from the Open Data Coalition" /></div>
              <div><label htmlFor="cs-p">Members present, one per line</label><textarea id="cs-p" rows={4} value={s.attendance} onChange={(e) => setS({ ...s, attendance: e.target.value })} /></div>
              <div><label htmlFor="cs-m">Minutes</label><textarea id="cs-m" rows={4} value={s.minutes} onChange={(e) => setS({ ...s, minutes: e.target.value })} /></div>
            </div>
            <div className="cm-record-foot">
              <label className="cm-check"><input type="checkbox" checked={s.quorum} onChange={(e) => setS({ ...s, quorum: e.target.checked })} /> A quorum was present</label>
              <button className="btn sm primary" disabled={pending || !s.committee} onClick={() => run(() => A.recordCommitteeSittingAction({ ...s, attendance: s.attendance.split("\n") }), "Sitting minuted", () => setS({ ...s, agenda: "", attendance: "", minutes: "" }))}>Enter in the minute book</button>
            </div>
          </>
        )}
        {tab === "evidence" && (
          <>
            <div className="field cd-grid">
              <BillPick id="h-b" value={h.billSlug} on={(v) => setH({ ...h, billSlug: v })} />
              <div><label htmlFor="h-k">Kind</label><select id="h-k" value={h.kind} onChange={(e) => setH({ ...h, kind: e.target.value })}><option value="memorandum">Written memorandum</option><option value="hearing">Public hearing</option></select></div>
              <div><label htmlFor="h-f">From</label><input id="h-f" type="text" value={h.fromName} onChange={(e) => setH({ ...h, fromName: e.target.value })} placeholder="Organisation or person" /></div>
              <div><label htmlFor="h-r">Received</label><input id="h-r" type="date" value={h.receivedAt} onChange={(e) => setH({ ...h, receivedAt: e.target.value })} /></div>
              <div className="wide"><label htmlFor="h-s">Summary</label><textarea id="h-s" rows={3} value={h.summary} onChange={(e) => setH({ ...h, summary: e.target.value })} /></div>
            </div>
            <div className="cm-record-foot"><span className="cm-note">Shown on the bill’s Parliamentary record and quoted in the report.</span>
              <button className="btn sm primary" disabled={pending || !h.billSlug} onClick={() => run(() => A.recordHearingAction(h), "Evidence recorded", () => setH({ ...h, fromName: "", summary: "" }))}>Record the evidence</button></div>
          </>
        )}
        {tab === "declaration" && (
          <>
            <div className="field cd-grid">
              <BillPick id="d-b" value={d.billSlug} on={(v) => setD({ ...d, billSlug: v })} />
              <div><label htmlFor="d-n">Member</label><input id="d-n" type="text" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Hon. … (leave empty to declare your own)" /></div>
              <div className="wide"><label htmlFor="d-t">The interest</label><input id="d-t" type="text" value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="e.g. Director of a data analytics company" /></div>
            </div>
            <div className="cm-record-foot"><span className="cm-note">Declared before the member takes part; listed in the committee’s report.</span>
              <button className="btn sm primary" disabled={pending || !d.billSlug} onClick={() => run(() => A.declareInterestAction(d), "Declaration recorded", () => setD({ ...d, name: "", note: "" }))}>Record the declaration</button></div>
          </>
        )}
        {tab === "time" && (
          <>
            <div className="field cd-grid">
              <BillPick id="x-b" value={x.billSlug} on={(v) => setX({ ...x, billSlug: v })} />
              <div><label htmlFor="x-d">Report by</label><input id="x-d" type="date" value={x.newDueAt} onChange={(e) => setX({ ...x, newDueAt: e.target.value })} /></div>
              <div className="wide"><label htmlFor="x-r">Why the committee needs more time</label><textarea id="x-r" rows={3} value={x.reason} onChange={(e) => setX({ ...x, reason: e.target.value })} /></div>
            </div>
            <div className="cm-record-foot"><span className="cm-note">The Speaker grants or refuses; the answer appears below.</span>
              <button className="btn sm primary" disabled={pending || !x.billSlug || !x.newDueAt} onClick={() => run(() => A.requestExtensionAction(x.billSlug, { newDueAt: x.newDueAt, reason: x.reason }), "Request sent to the Speaker", () => setX({ ...x, reason: "" }))}>Send to the Speaker</button></div>
          </>
        )}
      </div>
    </section>
  );
}
