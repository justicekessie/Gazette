"use client";
import { useState, useTransition } from "react";
import { submitDataRequestAction } from "@/app/desk-actions";

const KINDS = [["access", "A copy of my data"], ["correct", "Correct my data"], ["delete", "Delete my data"], ["object", "Stop a use of my data"], ["other", "Something else"]];

export function DataRequestForm({ signedIn }: { signedIn: boolean }) {
  const [f, setF] = useState({ kind: "access", detail: "", contact: "" });
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = () => start(async () => { const r = await submitDataRequestAction(f); setMsg(r.ok ? { ok: true, text: "Received. We answer within 30 days." + (signedIn ? " You will be told in Ghazette." : "") } : { ok: false, text: r.error }); if (r.ok) setF({ ...f, detail: "" }); });
  return (
    <div className="panel dr-form">
      <h3 className="eyebrow">Ask us about your data</h3>
      <p className="panel-sub" style={{ marginTop: -4 }}>For anything you cannot do yourself. We answer within 30 days.</p>
      <div className="field">
        <label htmlFor="dr-k">What are you asking for?</label>
        <select id="dr-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label htmlFor="dr-d">Details</label>
        <textarea id="dr-d" rows={3} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} />
        {!signedIn && <><label htmlFor="dr-c">Email or phone number for our reply</label><input id="dr-c" type="text" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></>}
      </div>
      {msg && <p className={msg.ok ? "ok-t" : "bad-t"} role="status" style={{ fontSize: 13 }}>{msg.text}</p>}
      <button className="btn primary sm" style={{ marginTop: 8 }} disabled={pending} onClick={send}>Send request</button>
    </div>
  );
}
