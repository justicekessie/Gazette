"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { startDraftAction } from "./actions";
import { Icon } from "@/components/Icon";


export function DraftsHome({ canStart }: { canStart: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const create = () => start(async () => {
    setError("");
    const r = await startDraftAction(title, summary);
    if (!r.ok) return setError(r.error);
    router.push(`/drafts/${r.data.slug}`);
  });
  if (!canStart) return <p className="panel-sub">Only verified MPs can start a draft. If you have an idea for a bill, an MP can adopt it.</p>;
  return (
    <section className="panel">
      <h2 className="eyebrow">Start a draft</h2>
      <p className="panel-sub" style={{ marginTop: -4 }}>You become its lead sponsor. It starts private; you choose when to invite colleagues and when to open it to citizens. Already have the text? <Link href="/import">Import a file</Link>.</p>
      <div className="field">
        <label htmlFor="d-title">Title</label>
        <input id="d-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Persons with Disability (Accessible Buildings) Bill, 2027" />
        <label htmlFor="d-sum">What the bill does, in a sentence or two</label>
        <textarea id="d-sum" value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} />
      </div>
      <button className="btn primary" disabled={pending} onClick={create} style={{ marginTop: 10 }}><Icon name="plus" size={14} /> Start draft</button>
      {error && <div className="err" role="alert">{error}</div>}
    </section>
  );
}
