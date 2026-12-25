"use client";
import { LegalEditor } from "@/components/LegalEditor";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { QueueItem } from "@/lib/queries";
import { CR_STATUS_LABEL, OUTCOME_LABEL, PROPOSAL_STATUS_LABEL, cap } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { decide } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { Diff } from "@/components/Diff";
import { Flags } from "@/components/Flags";
import { useToast } from "@/components/Toaster";
import { Split } from "@/components/viz";

const waitDays = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

const TYPE_PILL: Record<string, string> = { amend: "blue", delete: "red", insert: "green", keep: "outline" };
const STATUS_PILL: Record<string, string> = { open: "gold", merged: "green", rejected: "red", under_review: "gold", adopted: "green", partly_adopted: "blue", not_adopted: "red" };
type Outcome = "adopted" | "adopted_with_edits" | "not_adopted";

function worst(q: QueueItem) {
  return q.flags.some((f) => f.level === "conflict") ? "red" : q.flags.some((f) => f.level === "warning") ? "gold" : "green";
}

const today = () => new Date().toISOString().slice(0, 10);

type Votes = Record<string, { support: number; oppose: number; unsure: number }>;

export function MergePanel({ queue, userId, initialCode, asClerk, committees, votes = {} }: { queue: QueueItem[]; userId: string; initialCode?: string; asClerk: boolean; committees: string[]; votes?: Votes }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<"open" | "decided">(initialCode && queue.find((q) => q.code === initialCode)?.status !== "open" ? "decided" : "open");
  const list = queue.filter((q) => (tab === "open" ? q.status === "open" : q.status !== "open"));
  const [code, setCode] = useState<string | undefined>(initialCode ?? list[0]?.code);
  const [detail, setDetail] = useState(!!initialCode);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reason, setReason] = useState("");
  const [finalText, setFinalText] = useState("");
  const [sitting, setSitting] = useState(today());
  const [sheet, setSheet] = useState(false);
  const [pending, start] = useTransition();
  const cr = queue.find((q) => q.code === code) ?? list[0];

  useEffect(() => { setOutcome(null); setReason(""); setFinalText(cr?.newText ?? ""); }, [cr?.code]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.body.classList.toggle("has-mbar", detail);
    document.body.classList.toggle("sheet-open", sheet);
    document.body.classList.toggle("sheet-side", sheet);
    return () => document.body.classList.remove("has-mbar", "sheet-open", "sheet-side");
  }, [detail, sheet]);

  const counts = { open: queue.filter((q) => q.status === "open").length, decided: queue.filter((q) => q.status !== "open").length };
  const pick = (c: string) => { setCode(c); setDetail(true); window.scrollTo(0, 0); };
  const sup = cr ? cr.linked.reduce((s, p) => s + p.supportCount, 0) : 0;
  const own = cr?.authorId === userId;

  const record = () => {
    if (!cr || !outcome) return;
    if (reason.trim().length < 10) return toast("A public reason is required for every decision", "info");
    start(async () => {
      if (!sitting) return toast("Enter the date of the committee sitting", "info");
      const r = await decide({ crCode: cr.code, outcome, reason, finalText, billSlug: cr.billSlug, sittingDate: sitting });
      if (!r.ok) return toast(r.error, "info");
      toast(outcome === "not_adopted" ? `${cr.code} not adopted. ${fmtNum(r.data.supporters)} supporters will see the reason.` : `Merged into v${r.data.version}. ${fmtNum(r.data.supporters)} supporters will see the decision.`, outcome === "not_adopted" ? "x" : "merge");
      setTab("decided");
      router.refresh();
    });
  };

  return (
    <>
      <div className={`ws ws-merge ${detail ? "m-detail" : ""}`}>
        <aside className="ws-left">
          <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: 13 }}>Review queue</b><span className="spacer" /><span className="faint m-only" style={{ fontSize: 12 }}>Tap a request to review</span></div>
          <div className="sort" style={{ marginBottom: 14 }}>
            {(["open", "decided"] as const).map((t) => <button key={t} className={tab === t ? "on" : ""} style={{ flex: 1 }} onClick={() => { setTab(t); setCode(queue.find((q) => (t === "open" ? q.status === "open" : q.status !== "open"))?.code); }}>{cap(t)} · {counts[t]}</button>)}
          </div>
          {list.length ? list.map((q, i) => (
            <div key={q.code}>
            {(i === 0 || list[i - 1].billTitle !== q.billTitle) && <div className="q-bill">{q.billTitle}</div>}
            <div className={`queue-item ${q.code === cr?.code ? "on" : ""}`} onClick={() => pick(q.code)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && pick(q.code)}>
              <div className="row"><span className="branch" style={{ fontSize: 11 }}>{q.code}</span><span className={`pill ${worst(q)}`} title="AI check result"><Icon name={worst(q) === "green" ? "check" : "alert"} size={11} /></span><span className="spacer" /><span className={`pill ${STATUS_PILL[q.status]}`}>{CR_STATUS_LABEL[q.status]}</span></div>
              <div className="qt">{q.title}</div>
              <div className="faint" style={{ fontSize: 12 }}>{q.billTitle.replace(/, \d{4}$/, "")} · Clause {q.clauseNum}</div>
              <div className="row" style={{ fontSize: 12, marginTop: 6 }}><span className="muted">{q.author}</span><span className="spacer" />{q.status === "open" && <span className={waitDays(q.createdAt) >= 7 ? "bad-t" : "muted"} style={{ fontSize: 11.5 }}>{waitDays(q.createdAt)}d</span>}<b style={{ color: "var(--brand-ink)" }}><Icon name="users" size={12} /> {fmtNum(q.linked.reduce((s, p) => s + p.supportCount, 0))}</b></div>
            </div>
            </div>
          )) : <div className="empty">{tab === "open" ? "The queue is clear." : "No decisions yet."}</div>}
        </aside>

        <section className="ws-main">
          {!cr ? <div className="empty" style={{ marginTop: 40 }}>Select a change request.</div> : (
            <>
              <button className="m-back m-only" onClick={() => setDetail(false)}><Icon name="back" size={18} /> Review queue</button>
              <div className="row" style={{ marginBottom: 6, flexWrap: "wrap" }}><span className="branch">{cr.code}</span><span className={`pill ${STATUS_PILL[cr.status]}`}>{CR_STATUS_LABEL[cr.status]}</span><span className="faint" style={{ fontSize: 12.5 }}>{fmtDate(cr.createdAt)}</span></div>
              <h1 style={{ fontSize: 19, margin: "2px 0 2px", letterSpacing: "-.01em" }}>{cr.title}</h1>
              <div className="muted" style={{ fontSize: 12.5, marginBottom: 14 }}><Link href={`/bills/${cr.billSlug}`}>{cr.billTitle}</Link> · Clause {cr.clauseNum} “{cr.clauseHeading}” · by <b style={{ color: "var(--ink-2)" }}>{cr.author}</b>, {cr.authorRole}</div>
              <div className="section-title">Proposed change</div>
              <Diff from={cr.oldText} to={cr.newText} />
              {cr.stale && <div className="flag warning" style={{ marginTop: 8 }}><Icon name="alert" /><div><b>The clause has changed since this request was opened</b>It can only be marked not adopted, or the drafter can open a fresh request on the current text.</div></div>}
              <div className="section-title" style={{ marginTop: 16 }}>Rationale</div>
              <p style={{ margin: 0, fontSize: 14, color: "var(--ink-2)" }}>{cr.rationale}</p>
              {votes[cr.clauseId] && (() => { const v = votes[cr.clauseId], t = v.support + v.oppose + v.unsure || 1; return (
                <div className="said">
                  <div className="section-title" style={{ marginTop: 16 }}>What verified people said about clause {cr.clauseNum} as it stands</div>
                  <Split parts={[{ n: v.support, tone: "green", label: "Support" }, { n: v.unsure, tone: "grey", label: "Unsure" }, { n: v.oppose, tone: "red", label: "Oppose" }]} />
                  <div className="said-key"><span><b>{Math.round((v.support / t) * 100)}%</b> support</span><span><b>{Math.round((v.unsure / t) * 100)}%</b> unsure</span><span><b>{Math.round((v.oppose / t) * 100)}%</b> oppose</span><span className="faint">{fmtNum(t)} votes</span></div>
                </div>); })()}
              <div className="m-only" style={{ marginTop: 16 }}>
                <div className="section-title"><span className="ai-mark"><Icon name="spark" size={13} /> AI checks</span></div>
                <Flags flags={cr.flags} engine={cr.checkEngine} model={cr.checkModel} />
                <button className="btn" style={{ width: "100%", marginTop: 10, height: 42 }} onClick={() => setSheet(true)}><Icon name="users" size={15} /> {cr.linked.length} linked proposal{cr.linked.length === 1 ? "" : "s"} · {fmtNum(sup)} supporters</button>
              </div>
              {cr.status === "open" ? (
                own ? <div className="card" style={{ padding: "12px 14px", marginTop: 20 }}><b>You wrote this change request.</b> The committee chair, or the Clerk on the committee’s decision, must decide it.</div> : (
                <>
                  <div className="section-title" style={{ marginTop: 18, scrollMarginTop: 70 }} id="decisionTitle">Decision</div>
                  <div className="decision-opts">
                    {([["adopted", "accept", "check", "Accept & merge", "Merge as written"], ["adopted_with_edits", "edit", "doc", "Accept with edits", "Committee adjusts wording"], ["not_adopted", "reject", "x", "Not adopted", "Keep current text"]] as const).map(([o, cls, icon, label, sub]) => (
                      <button key={o} className={`dopt ${cls} ${outcome === o ? "on" : ""}`} disabled={cr.stale && o !== "not_adopted"} onClick={() => setOutcome(o)}><b><Icon name={icon} size={14} /> {label}</b><span>{sub}</span></button>
                    ))}
                  </div>
                  {outcome === "adopted_with_edits" && <div className="field"><label>Final wording</label><LegalEditor value={finalText} onChange={setFinalText} base={cr.oldText} label="Final wording" rows={5} /></div>}
                  {outcome && (
                    <>
                      <div className="field"><label htmlFor="sitting">{asClerk ? "Committee sitting that took this decision" : "Committee sitting"}</label>
                        <input id="sitting" type="date" max={today()} value={sitting} onChange={(e) => setSitting(e.target.value)} style={{ maxWidth: 200 }} />
                        {asClerk && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>The Clerk records the committee’s decision. The record names the committee and this sitting.</div>}</div>
                      <div className="field"><label>Public reason <span className="faint" style={{ fontWeight: 400 }}>— published in the decision log and shown to {fmtNum(sup)} supporters</span></label>
                        <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={outcome === "not_adopted" ? "e.g. The current wording already addresses this because…" : "e.g. Adopted to align with…"} autoFocus /></div>
                      <div className="row ws-actions" style={{ marginTop: 16 }}><span className="spacer" />
                        <button className={`btn ${outcome === "not_adopted" ? "danger" : "primary"}`} id="recordD" disabled={pending} onClick={record}>{pending ? <span className="spinner" /> : <Icon name={outcome === "not_adopted" ? "x" : "merge"} size={15} />} Record decision</button></div>
                    </>
                  )}
                </>)
              ) : cr.decision && (
                <div className="card" style={{ padding: "14px 16px", marginTop: 24 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}><span className={`pill ${cr.decision.outcome === "not_adopted" ? "red" : "green"}`}>{OUTCOME_LABEL[cr.decision.outcome]}</span><b>{cr.decision.by}</b><span className="faint" style={{ fontSize: 12 }}>{fmtDate(cr.decision.at)}</span></div>
                  <p style={{ margin: "8px 0 0" }}>{cr.decision.reason}</p>
                </div>
              )}
            </>
          )}
        </section>

        <aside className="ws-right" data-sheet="side" aria-label="AI checks and citizen proposals">
          {cr && (
            <>
              <div className="sheet-head"><b>{cr.code} · evidence</b><button className="icon-btn sheet-x" onClick={() => setSheet(false)} aria-label="Close"><Icon name="x" /></button></div>
              <div className="section-title"><span className="ai-mark"><Icon name="spark" size={13} /> AI checks</span></div>
              <div style={{ marginBottom: 16 }}><Flags flags={cr.flags} engine={cr.checkEngine} model={cr.checkModel} /></div>
              <div className="section-title">Citizen proposals addressed · {fmtNum(sup)} supporters</div>
              {cr.linked.length ? cr.linked.map((p) => (
                <div key={p.id} className="linked"><div style={{ flex: 1 }}>
                  <div className="row" style={{ marginBottom: 4 }}><span className={`pill ${TYPE_PILL[p.type]}`}>{cap(p.type)}</span><span className={`pill ${STATUS_PILL[p.status]}`}>{PROPOSAL_STATUS_LABEL[p.status]}</span></div>
                  {p.reason}<div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{p.author}</div></div><span className="sup">{fmtNum(p.supportCount)}</span></div>
              )) : <div className="faint">None linked.</div>}
              <div className="section-title" style={{ marginTop: 16 }}>Other proposals on this clause</div>
              {cr.others.length ? cr.others.map((p) => <div key={p.id} className="linked"><span style={{ flex: 1 }}>{p.reason}</span><span className="sup">{fmtNum(p.supportCount)}</span></div>) : <div className="faint" style={{ fontSize: 13 }}>None.</div>}
            </>
          )}
        </aside>
      </div>
      <div className="sheet-backdrop" onClick={() => setSheet(false)} />
      {cr && (
        <nav className="mbar" aria-label="Review actions">
          <button className="btn mb-toc" onClick={() => setDetail(false)} aria-label="Back to queue"><Icon name="back" size={20} /></button>
          <button className="mb-clause" onClick={() => setSheet(true)}><small className="mb-ai"><span className={`pill ${worst(cr)}`} style={{ height: 16, padding: "0 5px" }}><Icon name={worst(cr) === "green" ? "check" : "alert"} size={10} /></span> AI · {cr.linked.length} linked · {fmtNum(sup)} supporters</small><span>{cr.code} · Clause {cr.clauseNum} {cr.clauseHeading}</span></button>
          {cr.status === "open" && !own && <button className="btn primary" onClick={() => document.getElementById("decisionTitle")?.scrollIntoView({ behavior: "smooth", block: "start" })}><Icon name="merge" size={16} /> Decide</button>}
        </nav>
      )}
    </>
  );
}
