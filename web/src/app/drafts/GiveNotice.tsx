"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import { giveNoticeAction } from "@/app/desk-actions";

type Mine = { id: string; kind: string; title: string; status: string; reason: string | null };

export function GiveNotice({ bills, mine }: { bills: { slug: string; title: string }[]; mine: Mine[] }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [f, setF] = useState({ kind: "question", title: "", text: "", billSlug: "" });
  const send = () => start(async () => { setError(""); const r = await giveNoticeAction(f); if (!r.ok) return setError(r.error); toast("Notice given. The Speaker decides whether to admit it.", "check"); setF({ ...f, title: "", text: "" }); router.refresh(); });
  return (
    <section className="panel">
      <h2 className="eyebrow">Give notice</h2>
      <p className="panel-sub" style={{ marginTop: -4 }}>Of a question to a Minister, a statement or a motion. The Speaker admits it before it goes on the Order Paper.</p>
      {error && <div className="err" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="n-k">Kind</label>
        <select id="n-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="question">Question to a Minister</option><option value="statement">Statement</option><option value="motion">Motion</option></select>
        <label htmlFor="n-t">Title</label><input id="n-t" type="text" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <label htmlFor="n-x">Text</label><textarea id="n-x" rows={4} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
        <label htmlFor="n-b">On a bill (optional)</label>
        <select id="n-b" value={f.billSlug} onChange={(e) => setF({ ...f, billSlug: e.target.value })}><option value="">None</option>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select>
      </div>
      <button className="btn sm primary" style={{ marginTop: 10 }} disabled={pending} onClick={send}>Give notice</button>
      {mine.length > 0 && <div className="kv" style={{ marginTop: 12 }}>{mine.map((n) => <div key={n.id}><span>{n.title}{n.reason ? <span className="sub">{n.reason}</span> : null}</span><b className={n.status === "admitted" ? "ok-t" : n.status === "declined" ? "bad-t" : "warn-t"}>{n.status === "pending" ? "Waiting" : n.status === "admitted" ? "Admitted" : "Not admitted"}</b></div>)}</div>}
    </section>
  );
}
