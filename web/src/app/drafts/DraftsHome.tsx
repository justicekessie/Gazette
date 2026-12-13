"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { myDrafts } from "@/lib/services/drafts";
import { cap, stageLabel } from "@/lib/domain";
import { startDraftAction } from "./actions";
import { Icon } from "@/components/Icon";

type Row = Awaited<ReturnType<typeof myDrafts>>[number];
const ROLE: Record<string, string> = { lead: "Lead sponsor", co: "Co-sponsor", contributor: "Contributor", reviewer: "Reviewer" };

export function DraftsHome({ rows, canStart }: { rows: Row[]; canStart: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const invites = rows.filter((r) => r.pending);
  const mine = rows.filter((r) => !r.pending);
  const create = () => start(async () => {
    setError("");
    const r = await startDraftAction(title, summary);
    if (!r.ok) return setError(r.error);
    router.push(`/drafts/${r.data.slug}`);
  });
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1>Drafts</h1>
      <p className="muted" style={{ marginTop: 0 }}>Private members’ bills being prepared before they go to the Speaker. A draft is not before Parliament until the Speaker approves it and the Clerk records its Gazette notice.</p>
      {invites.length > 0 && (
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Invitations</h3>
          {invites.map((r) => (
            <div key={r.slug + r.role} className="person-row">
              <div><b>{r.title}</b><div className="faint" style={{ fontSize: 12 }}>{r.invitedBy} invites you as {ROLE[r.role]?.toLowerCase()}</div></div>
              {r.role !== "lead" && r.role !== "co" && r.visibility === "private"
                ? <span className="faint" style={{ fontSize: 12.5 }}>The sponsors have made this draft private for now.</span>
                : <Link className="btn sm primary" href={`/drafts/${r.slug}`}>Review invitation</Link>}
            </div>
          ))}
        </div>
      )}
      {mine.length ? (
        <table className="t" style={{ marginBottom: 20 }}><thead><tr><th>Draft</th><th>Your role</th><th>Stage</th><th>Visibility</th><th>Version</th></tr></thead>
          <tbody>{mine.map((r) => (
            <tr key={r.slug + r.role}><td><Link href={`/drafts/${r.slug}`}><b>{r.title}</b></Link></td><td>{ROLE[r.role]}</td><td>{stageLabel(r.stage, "draft")}</td><td>{cap(r.visibility)}</td><td>v{r.version}</td></tr>
          ))}</tbody></table>
      ) : <div className="empty" style={{ marginBottom: 20 }}>You are not working on any drafts yet.</div>}
      {canStart ? (
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ marginTop: 0 }}>Start a draft</h3>
          <p className="faint" style={{ marginTop: 0 }}>You become its lead sponsor. It starts private; you choose when to invite colleagues and when to open it to citizens. Already have the text? <Link href="/import">Import a file</Link> instead.</p>
          <div className="field">
            <label htmlFor="d-title">Title</label>
            <input id="d-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Persons with Disability (Accessible Buildings) Bill, 2027" />
            <label htmlFor="d-sum">What the bill does, in a sentence or two</label>
            <textarea id="d-sum" value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} />
          </div>
          <button className="btn primary" disabled={pending} onClick={create} style={{ marginTop: 10 }}><Icon name="plus" size={14} /> Start draft</button>
          {error && <div className="err" role="alert">{error}</div>}
        </div>
      ) : (
        <p className="faint">Only verified MPs can start a draft. If you have an idea for a bill, an MP can adopt it.</p>
      )}
    </div>
  );
}
