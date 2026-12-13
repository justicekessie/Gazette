"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { GazettementQueue } from "@/lib/services/gazettement";
import { fmtDate } from "@/lib/text";
import { checkRequestAction, committeeAdviceAction, recordGazettementAction } from "@/app/speaker/actions";
import { GazettementPack } from "@/components/GazettementPack";

type Req = GazettementQueue["open"][number];
const today = () => new Date().toISOString().slice(0, 10);

function DeskItem({ r, onDone }: { r: Req; onDone: (m: string) => void }) {
  const [note, setNote] = useState("");
  const [advice, setAdvice] = useState("");
  const [n, setN] = useState({ number: "", publishedAt: today(), documentUrl: "", inputOpensAt: "", inputClosesAt: "" });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, msg: string) => start(async () => {
    setError("");
    const res = await fn();
    if (!res.ok) return setError(res.error);
    onDone(msg);
  });
  const set = (k: keyof typeof n) => (e: { target: { value: string } }) => setN({ ...n, [k]: e.target.value });
  return (
    <div className="card" style={{ padding: 16, marginBottom: 14 }}>
      <GazettementPack r={r} />
      <div className="desk-action">
        {r.status === "submitted" && !r.clerkCheckedAt && (
          <>
            <b>Step 1. Check the pack is complete</b>
            <textarea aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the sponsors (required if something is missing)" rows={2} />
            <div className="row" style={{ gap: 6 }}>
              <button className="btn primary sm" disabled={pending} onClick={() => run(() => checkRequestAction(r.id, true, note), "Pack marked complete and referred to the committee.")}>Pack complete</button>
              <button className="btn sm" disabled={pending} onClick={() => run(() => checkRequestAction(r.id, false, note), "Returned to the sponsors.")}>Return as incomplete</button>
            </div>
          </>
        )}
        {r.status === "submitted" && r.clerkCheckedAt && !r.committeeAdvice && (
          <>
            <b>Step 2. Record the advice of the Committee on Private Members’ Bills</b>
            <textarea aria-label="Committee advice" value={advice} onChange={(e) => setAdvice(e.target.value)} placeholder="e.g. The Committee advises that the Bill may proceed, and recommends…" rows={3} />
            <button className="btn primary sm" disabled={pending} onClick={() => run(() => committeeAdviceAction(r.id, advice), "Advice recorded. The Speaker has been told.")}>Record advice</button>
          </>
        )}
        {r.status === "submitted" && r.committeeAdvice && <div className="faint">With the Speaker for a decision.</div>}
        {r.status === "approved" && (
          <>
            <b>Step 3. Approved by the Speaker{r.decidedAt && ` on ${fmtDate(r.decidedAt)}`}. Record the Gazette notice once it is published.</b>
            <div className="faint" style={{ fontSize: 12.5 }}>Recording the notice moves the bill into the House record as version 1.0, “As gazetted”. First reading can follow 14 days after the Gazette date unless the Speaker certifies urgency.</div>
            <div className="notice-grid">
              <label>Notice number<input value={n.number} onChange={set("number")} placeholder="e.g. Gazette No. 112" /></label>
              <label>Gazette date<input value={n.publishedAt} onChange={set("publishedAt")} placeholder="YYYY-MM-DD" /></label>
              <label>Link to the PDF (optional)<input value={n.documentUrl} onChange={set("documentUrl")} placeholder="https://…" /></label>
              <label>Public input opens (optional)<input value={n.inputOpensAt} onChange={set("inputOpensAt")} placeholder="YYYY-MM-DD" /></label>
              <label>Public input closes (optional)<input value={n.inputClosesAt} onChange={set("inputClosesAt")} placeholder="YYYY-MM-DD" /></label>
            </div>
            <button className="btn primary sm" disabled={pending} onClick={() => run(() => recordGazettementAction(r.id, n), "Gazette notice recorded. The bill is now before Parliament.")}>Record Gazette notice</button>
          </>
        )}
        {error && <div className="err" role="alert">{error}</div>}
      </div>
    </div>
  );
}

export function GazettementDesk({ q, onDone }: { q: GazettementQueue; onDone: (m: string) => void }) {
  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>Requests from sponsors of private members’ bills. Check each pack, record the committee’s advice, and once the Speaker approves and the Gazette is out, record the notice.</p>
      {q.open.length ? q.open.map((r) => <DeskItem key={r.id} r={r} onDone={onDone} />) : <div className="empty">No requests waiting.</div>}
      {q.recent.length > 0 && (
        <table className="t" style={{ marginTop: 16 }}><thead><tr><th>Recent</th><th>Outcome</th><th>Note</th></tr></thead>
          <tbody>{q.recent.map((r) => <tr key={r.id}><td>{r.track === "gazetted" ? <Link href={`/bills/${r.slug}`}>{r.title}</Link> : r.title}<div className="faint" style={{ fontSize: 12 }}>{fmtDate(r.createdAt)}</div></td><td>{r.status}</td><td>{r.reason ?? "—"}</td></tr>)}</tbody></table>
      )}
    </>
  );
}
