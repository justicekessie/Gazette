"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ModerationQueue } from "@/lib/queries";
import { CATEGORY_LABEL, REPORT_CATEGORIES, cap } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { decideAppealAction, moderateAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

type Item = ModerationQueue["pending"][number];

function ProposalBody({ p }: { p: Item }) {
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {p.moderation === "held" && <span className="pill gold">Held by screening</span>}
        {p.moderation === "removed" && <span className="pill red">Removed</span>}
        {p.reports.length > 0 && <span className="pill red">{p.reports.length} report{p.reports.length > 1 ? "s" : ""}</span>}
        <span className="pill outline">{cap(p.type)}</span>
        <span className="spacer" /><span className="faint" style={{ fontSize: 12 }}>{fmtDate(p.createdAt)}</span>
      </div>
      <div className="faint" style={{ fontSize: 12.5, marginTop: 6 }}><Link href={`/bills/${p.billSlug}?clause=${p.clauseKey}`}>{p.billTitle}</Link> · Clause {p.clauseNum} “{p.clauseHeading}” · {p.author}</div>
      {p.type === "delete" ? <div className="ptext" style={{ color: "var(--red)", textDecoration: "line-through" }}>Delete this clause</div> : p.text ? <div className="ptext">{p.text}</div> : null}
      <div style={{ fontSize: 13.5 }}>{p.reason}</div>
      {p.flags.length > 0 && (
        <div style={{ marginTop: 10 }}>{p.flags.map((f, i) => <div key={i} className="flag warning" style={{ marginTop: 4 }}><Icon name="info" /><div><b>{CATEGORY_LABEL[f.category]}</b>{f.reason}</div></div>)}</div>
      )}
      {p.reports.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}><b>Reports:</b> {p.reports.map((r, i) => <span key={i}>{i > 0 && " · "}{CATEGORY_LABEL[r.category]}{r.note ? ` (“${r.note}”)` : ""}</span>)}</div>
      )}
    </>
  );
}

function QueueItem({ p, onDone }: { p: Item; onDone: (msg: string) => void }) {
  const [category, setCategory] = useState<string>(p.flags[0]?.category ?? p.reports[0]?.category ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const act = (action: "publish" | "remove") => start(async () => {
    setError("");
    const r = await moderateAction(p.id, action, category, reason, p.billSlug);
    if (!r.ok) return setError(r.error);
    onDone(action === "publish" ? (p.moderation === "held" ? "Published. The author has been told." : "Reports dismissed; the proposal stays up.") : "Removed. The author has been told why and can appeal.");
  });
  return (
    <div className="card mod-item">
      <ProposalBody p={p} />
      <div className="mod-actions">
        <button className="btn primary" disabled={pending} onClick={() => act("publish")}><Icon name="check" size={14} /> {p.moderation === "held" ? "Publish" : "Keep up"}</button>
        <span className="faint" style={{ fontSize: 12, alignSelf: "center" }}>or remove:</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">Choose a category…</option>
          {REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason shown to the author" aria-label="Reason" />
        <button className="btn danger" disabled={pending} onClick={() => act("remove")}><Icon name="x" size={14} /> Remove</button>
      </div>
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}

function AppealItem({ a, me, onDone }: { a: ModerationQueue["appeals"][number]; me: string; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const own = a.proposal.moderatedById === me;
  const decide = (outcome: "upheld" | "overturned") => start(async () => {
    setError("");
    const r = await decideAppealAction(a.id, outcome, reason);
    if (!r.ok) return setError(r.error);
    onDone(outcome === "overturned" ? "Restored. The author has been told." : "Removal upheld. The author has been told why.");
  });
  return (
    <div className="card mod-item">
      <ProposalBody p={a.proposal} />
      <div className="mod-banner removed" style={{ marginTop: 10 }}><b>Removed {a.proposal.moderatedAt && fmtDate(a.proposal.moderatedAt)}{a.proposal.moderatedBy ? ` by ${a.proposal.moderatedBy}` : ""}:</b> {a.proposal.moderationCategory && CATEGORY_LABEL[a.proposal.moderationCategory]}. {a.proposal.moderationReason}</div>
      <div className="mod-banner held" style={{ marginTop: 6 }}><b>Author’s appeal ({fmtDate(a.createdAt)}):</b> {a.text}</div>
      {own ? <div className="faint" style={{ marginTop: 10, fontSize: 12.5 }}>You removed this proposal, so a different moderator must decide the appeal.</div> : (
        <div className="mod-actions">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason shown to the author" aria-label="Reason" />
          <button className="btn primary" disabled={pending} onClick={() => decide("overturned")}>Restore</button>
          <button className="btn" disabled={pending} onClick={() => decide("upheld")}>Keep removed</button>
        </div>
      )}
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}

export function ModerationQueueView({ data, me, initialTab }: { data: ModerationQueue; me: string; initialTab: "queue" | "appeals" | "decided" }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const done = (msg: string) => { toast(msg, "shield"); router.refresh(); };
  const tabs = [["queue", `Queue · ${data.pending.length}`], ["appeals", `Appeals · ${data.appeals.length}`], ["decided", "Recent decisions"]] as const;
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1>Moderation</h1>
      <p className="muted" style={{ marginTop: 0 }}>Proposals held by automatic screening and proposals people have reported. Publish or remove with a reason; never edit what people wrote. Strong criticism of the bill or of officials is legitimate and stays up.</p>
      <div className="sort" style={{ margin: "12px 0 16px", maxWidth: 520 }}>
        {tabs.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} style={{ flex: 1 }} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === "queue" && (data.pending.length ? data.pending.map((p) => <QueueItem key={p.id} p={p} onDone={done} />) : <div className="empty">Nothing waiting. The queue is clear.</div>)}
      {tab === "appeals" && (data.appeals.length ? data.appeals.map((a) => <AppealItem key={a.id} a={a} me={me} onDone={done} />) : <div className="empty">No open appeals.</div>)}
      {tab === "decided" && (data.decided.length ? (
        <table className="t"><thead><tr><th>Proposal</th><th>Outcome</th><th>Reason</th><th>When</th></tr></thead>
          <tbody>{data.decided.map((p) => (
            <tr key={p.id}><td style={{ maxWidth: 320 }}>{p.reason}<div className="faint" style={{ fontSize: 12 }}>{p.billTitle} · Clause {p.clauseNum}</div></td>
              <td><span className={`pill ${p.moderation === "removed" ? "red" : "green"}`}>{p.moderation === "removed" ? "Removed" : "Published"}</span>{p.appealStatus && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Appeal {p.appealStatus}</div>}</td>
              <td style={{ maxWidth: 260 }}>{p.moderation === "removed" ? p.moderationReason : "—"}</td>
              <td>{p.moderatedAt && fmtDate(p.moderatedAt)}{p.moderatedBy && <div className="faint" style={{ fontSize: 12 }}>{p.moderatedBy}</div>}</td></tr>
          ))}</tbody></table>
      ) : <div className="empty">No decisions yet.</div>)}
    </div>
  );
}
