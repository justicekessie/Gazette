"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { MinorityStatementItem } from "@/lib/services/house";
import { fmtDate } from "@/lib/text";
import { fileMinorityAction, withdrawMinorityAction } from "@/app/house-actions";
import { useToast } from "@/components/Toaster";

/** Minority views on the committee's report, shown in the decision log. Verified MPs can file one. */
export function MinorityStatements({ slug, items, canFile, reportLaid }: { slug: string; items: MinorityStatementItem[]; canFile: boolean; reportLaid: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [joined, setJoined] = useState("");
  const [pending, start] = useTransition();
  if (!reportLaid && !items.length) return null;
  const mine = items.some((i) => i.mine);
  return (
    <section style={{ marginTop: 22 }} aria-labelledby="minority-h">
      <h3 id="minority-h" style={{ fontFamily: "var(--serif)", fontWeight: 600, fontSize: 17, margin: "0 0 2px" }}>Minority statements on the committee’s report</h3>
      <p className="muted" style={{ margin: "0 0 10px", fontSize: 13 }}>MPs who disagree with the committee’s report can put their view on the record. Statements are published as written.</p>
      {items.length ? items.map((s) => (
        <div key={s.id} className="card minority">
          <div className="row" style={{ flexWrap: "wrap" }}><b>{s.author}</b>{s.seat && <span className="faint" style={{ fontSize: 12 }}>{s.seat}</span>}<span className="spacer" /><span className="faint" style={{ fontSize: 12 }}>{fmtDate(s.createdAt)}</span></div>
          {s.joinedBy && <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>Joined by {s.joinedBy}</div>}
          <div className="minority-body">{s.body}</div>
          {s.mine && <button className="btn sm" disabled={pending} onClick={() => start(async () => { const r = await withdrawMinorityAction(slug, s.id); if (!r.ok) return toast(r.error, "info"); toast("Statement withdrawn"); router.refresh(); })}>Withdraw my statement</button>}
        </div>
      )) : <div className="faint" style={{ fontSize: 13 }}>No minority statements have been filed.</div>}
      {canFile && reportLaid && !mine && (
        open ? (
          <form className="card minority" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await fileMinorityAction(slug, body, joined); if (!r.ok) return toast(r.error, "info"); toast("Minority statement filed"); setOpen(false); setBody(""); setJoined(""); router.refresh(); }); }}>
            <div className="field"><label htmlFor="ms-body">Your minority view</label><textarea id="ms-body" value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 140 }} placeholder="Set out where you disagree with the committee’s report, and why." /></div>
            <div className="field"><label htmlFor="ms-joined">Joined by <span className="faint" style={{ fontWeight: 400 }}>(optional, names of other MPs)</span></label><input id="ms-joined" value={joined} onChange={(e) => setJoined(e.target.value)} /></div>
            <div className="row"><span className="spacer" /><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" disabled={pending}>File statement</button></div>
          </form>
        ) : <button className="btn" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>File a minority statement</button>
      )}
    </section>
  );
}
